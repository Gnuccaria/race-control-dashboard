//! Login con Discord per un'app desktop (RFC 8252): apre il browser di sistema sulla pagina
//! di autorizzazione e attende il ritorno su un indirizzo locale (loopback).
//! Il codice ricevuto viene restituito al frontend, che completa lo scambio con PKCE.

use std::io::{BufRead, BufReader, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

/// Solo la pagina di autorizzazione ufficiale di Discord può essere aperta da questo comando.
const DISCORD_AUTHORIZE_URL_PREFIX: &str = "https://discord.com/oauth2/authorize?";
const REDIRECT_PATH: &str = "/discord/callback";
const LOGIN_TIMEOUT: Duration = Duration::from_secs(5 * 60);
const POLL_INTERVAL: Duration = Duration::from_millis(150);

static IS_AUTHORIZATION_CANCELLED: AtomicBool = AtomicBool::new(false);

/// Pagina mostrata nel browser a login concluso. Titolo e messaggio arrivano dal frontend,
/// già tradotti nella lingua dell'app, e vengono resi sicuri prima di inserirli nell'HTML.
fn completed_page(title: &str, message: &str) -> String {
    format!(
        r#"<!doctype html><html><meta charset="utf-8"><title>{title}</title>
<body style="font-family:system-ui,sans-serif;display:grid;place-items:center;min-height:90vh;margin:0;background:#f1f3f2;color:#20262e">
<main style="text-align:center"><h1 style="font-weight:600">{title}</h1><p>{message}</p></main></body></html>"#,
        title = escape_html(title),
        message = escape_html(message),
    )
}

fn escape_html(text: &str) -> String {
    text.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

/// Apre Discord nel browser e restituisce il percorso di ritorno (es. "/discord/callback?code=...&state=...").
/// Errori restituiti al frontend: LOGIN_TIMEOUT, LOGIN_CANCELLED, PORT_IN_USE, INVALID_AUTHORIZE_URL.
#[tauri::command]
pub async fn authorize_in_browser(
    window: tauri::Window,
    authorize_url: String,
    redirect_port: u16,
    completion_page_title: String,
    completion_page_message: String,
) -> Result<String, String> {
    if !authorize_url.starts_with(DISCORD_AUTHORIZE_URL_PREFIX) {
        return Err("INVALID_AUTHORIZE_URL".into());
    }

    let completion_page = completed_page(&completion_page_title, &completion_page_message);
    let redirect_target = tauri::async_runtime::spawn_blocking(move || {
        wait_for_redirect(&authorize_url, redirect_port, &completion_page)
    })
    .await
    .map_err(|join_error| join_error.to_string())??;

    // Riporta in primo piano la finestra dell'app dopo il passaggio dal browser.
    let _ = window.set_focus();
    Ok(redirect_target)
}

/// Interrompe un login in corso (pulsante "Annulla" nella schermata di accesso).
#[tauri::command]
pub fn cancel_browser_authorization() {
    IS_AUTHORIZATION_CANCELLED.store(true, Ordering::SeqCst);
}

fn wait_for_redirect(
    authorize_url: &str,
    redirect_port: u16,
    completion_page: &str,
) -> Result<String, String> {
    IS_AUTHORIZATION_CANCELLED.store(false, Ordering::SeqCst);

    // Il listener è attivo prima di aprire il browser: il ritorno non può andare perso.
    let listener =
        TcpListener::bind(("127.0.0.1", redirect_port)).map_err(|_| "PORT_IN_USE".to_string())?;
    listener
        .set_nonblocking(true)
        .map_err(|io_error| io_error.to_string())?;

    tauri_plugin_opener::open_url(authorize_url, None::<&str>)
        .map_err(|opener_error| opener_error.to_string())?;

    let deadline = Instant::now() + LOGIN_TIMEOUT;
    loop {
        if IS_AUTHORIZATION_CANCELLED.load(Ordering::SeqCst) {
            return Err("LOGIN_CANCELLED".into());
        }
        if Instant::now() >= deadline {
            return Err("LOGIN_TIMEOUT".into());
        }

        match listener.accept() {
            Ok((stream, _)) => {
                if let Some(redirect_target) = read_redirect_target(stream, completion_page) {
                    return Ok(redirect_target);
                }
            }
            Err(accept_error) if accept_error.kind() == std::io::ErrorKind::WouldBlock => {
                std::thread::sleep(POLL_INTERVAL);
            }
            Err(accept_error) => return Err(accept_error.to_string()),
        }
    }
}

/// Legge la prima riga della richiesta HTTP. Restituisce il percorso solo se è quello di ritorno;
/// le altre richieste (es. /favicon.ico) ricevono un 404 e l'attesa continua.
fn read_redirect_target(mut stream: TcpStream, completion_page: &str) -> Option<String> {
    stream.set_nonblocking(false).ok()?;
    stream.set_read_timeout(Some(Duration::from_secs(5))).ok()?;

    let mut request_line = String::new();
    BufReader::new(&stream).read_line(&mut request_line).ok()?;
    let request_target = request_line.split_whitespace().nth(1)?.to_string();

    if request_target.starts_with(REDIRECT_PATH) {
        write_response(&mut stream, "200 OK", completion_page);
        Some(request_target)
    } else {
        write_response(&mut stream, "404 Not Found", "");
        None
    }
}

fn write_response(stream: &mut TcpStream, status: &str, body: &str) {
    let _ = write!(
        stream,
        "HTTP/1.1 {status}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
    let _ = stream.flush();
}

/// Test di caratterizzazione (Fase 5): fotografano il comportamento attuale del ritorno OAuth.
/// `code`, `state` ed `error` non si leggono in Rust: il percorso passa così com'è al frontend,
/// che lo controlla in TypeScript. L'apertura del browser (`wait_for_redirect`) non si prova qui;
/// si prova la lettura di una connessione, cioè ciò che il ciclo fa a ogni richiesta ricevuta.
#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Read;
    use std::net::Shutdown;

    const PAGE: &str = "<!doctype html><title>Accesso completato</title>";

    struct Exchange {
        redirect_target: Option<String>,
        response: Vec<u8>,
    }

    impl Exchange {
        fn response_text(&self) -> String {
            String::from_utf8(self.response.clone()).expect("risposta in UTF-8")
        }
    }

    /// Manda `request` su una connessione locale vera e la fa leggere a `read_redirect_target`.
    /// Il client chiude la scrittura dopo la richiesta: così la lettura non aspetta il timeout.
    fn exchange(request: &[u8]) -> Exchange {
        let listener = TcpListener::bind(("127.0.0.1", 0)).expect("porta libera");
        let mut client = TcpStream::connect(listener.local_addr().unwrap()).expect("connessione");
        client.write_all(request).unwrap();
        client.shutdown(Shutdown::Write).unwrap();

        let (server_side, _) = listener.accept().unwrap();
        // Come in `wait_for_redirect`, dove il listener è non bloccante.
        server_side.set_nonblocking(true).unwrap();
        let redirect_target = read_redirect_target(server_side, PAGE);

        client
            .set_read_timeout(Some(Duration::from_secs(10)))
            .unwrap();
        let mut response = Vec::new();
        client
            .read_to_end(&mut response)
            .expect("risposta letta fino alla chiusura");
        Exchange {
            redirect_target,
            response,
        }
    }

    fn get(target: &str) -> Exchange {
        exchange(format!("GET {target} HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n").as_bytes())
    }

    fn expected_response(status: &str, body: &str) -> String {
        format!(
            "HTTP/1.1 {status}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
            body.len()
        )
    }

    #[test]
    fn il_percorso_di_ritorno_e_quello_atteso_dal_frontend() {
        assert_eq!(REDIRECT_PATH, "/discord/callback");
    }

    #[test]
    fn ritorno_con_code_e_state_passa_invariato_e_mostra_la_pagina_finale() {
        let result = get("/discord/callback?code=abc123&state=xyz789");
        assert_eq!(
            result.redirect_target.as_deref(),
            Some("/discord/callback?code=abc123&state=xyz789")
        );
        assert_eq!(result.response_text(), expected_response("200 OK", PAGE));
    }

    #[test]
    fn ritorno_con_error_passa_invariato() {
        let target = "/discord/callback?error=access_denied&error_description=The+resource+owner+denied&state=xyz";
        let result = get(target);
        assert_eq!(result.redirect_target.as_deref(), Some(target));
        assert_eq!(result.response_text(), expected_response("200 OK", PAGE));
    }

    #[test]
    fn i_parametri_non_vengono_decodificati_ne_riordinati() {
        let target = "/discord/callback?state=a%2Bb%20c&code=x+y&code=dup&extra=%3Cscript%3E";
        assert_eq!(get(target).redirect_target.as_deref(), Some(target));
    }

    #[test]
    fn ritorno_senza_parametri_passa_comunque() {
        let result = get("/discord/callback");
        assert_eq!(result.redirect_target.as_deref(), Some("/discord/callback"));
        assert_eq!(result.response_text(), expected_response("200 OK", PAGE));
    }

    #[test]
    fn conta_solo_l_inizio_del_percorso() {
        for target in [
            "/discord/callbackXYZ",
            "/discord/callback/altro",
            "/discord/callback#frammento",
        ] {
            let result = get(target);
            assert_eq!(result.redirect_target.as_deref(), Some(target), "{target}");
            assert_eq!(result.response_text(), expected_response("200 OK", PAGE));
        }
    }

    #[test]
    fn il_metodo_e_la_versione_http_non_vengono_controllati() {
        for request in [
            "POST /discord/callback?code=a HTTP/1.1\r\n\r\n",
            "HEAD /discord/callback?code=a HTTP/1.0\r\n\r\n",
            "GET /discord/callback?code=a\r\n",
        ] {
            let result = exchange(request.as_bytes());
            assert_eq!(
                result.redirect_target.as_deref(),
                Some("/discord/callback?code=a"),
                "{request:?}"
            );
        }
    }

    #[test]
    fn altri_percorsi_ricevono_404_e_l_attesa_continua() {
        // `None` è ciò che fa proseguire il ciclo di `wait_for_redirect`.
        for target in [
            "/favicon.ico",
            "/",
            "/discord",
            "/discord/callbac",
            "/Discord/callback?code=a",
            "/x/discord/callback?code=a",
            "http://127.0.0.1/discord/callback?code=a",
        ] {
            let result = get(target);
            assert_eq!(result.redirect_target, None, "{target}");
            assert_eq!(
                result.response_text(),
                expected_response("404 Not Found", ""),
                "{target}"
            );
        }
    }

    #[test]
    fn si_legge_solo_la_prima_riga_della_richiesta() {
        let result = exchange(
            b"GET /favicon.ico HTTP/1.1\r\nReferer: http://127.0.0.1/discord/callback?code=a\r\n\r\n",
        );
        assert_eq!(result.redirect_target, None);

        let result =
            exchange(b"GET /discord/callback?code=a HTTP/1.1\r\nX-Altro: /favicon.ico\r\n\r\n");
        assert_eq!(
            result.redirect_target.as_deref(),
            Some("/discord/callback?code=a")
        );
    }

    #[test]
    fn richiesta_malformata_ignorata_senza_risposta() {
        for request in [
            &b""[..],
            b"\r\n",
            b"   \r\n",
            b"GET\r\n",
            b"/discord/callback\r\n",
            b"GET /discord/\xff\xfe/callback HTTP/1.1\r\n",
        ] {
            let result = exchange(request);
            assert_eq!(result.redirect_target, None, "{request:?}");
            assert!(result.response.is_empty(), "{request:?}");
        }
    }

    #[test]
    fn richiesta_senza_fine_riga_letta_fino_alla_chiusura() {
        let result = exchange(b"GET /discord/callback?code=a HTTP/1.1");
        assert_eq!(
            result.redirect_target.as_deref(),
            Some("/discord/callback?code=a")
        );
    }

    #[test]
    fn client_che_non_scrive_nulla_viene_lasciato_dopo_5_secondi() {
        let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
        let mut client = TcpStream::connect(listener.local_addr().unwrap()).unwrap();
        let (server_side, _) = listener.accept().unwrap();

        let started = Instant::now();
        assert_eq!(read_redirect_target(server_side, PAGE), None);
        let waited = started.elapsed();
        assert!(waited >= Duration::from_millis(4900), "{waited:?}");
        assert!(waited < Duration::from_secs(10), "{waited:?}");

        let mut response = Vec::new();
        client
            .set_read_timeout(Some(Duration::from_secs(10)))
            .unwrap();
        client.read_to_end(&mut response).unwrap();
        assert!(response.is_empty());
    }

    #[test]
    fn content_length_conta_i_byte_non_i_caratteri() {
        let page = completed_page("Accès réussi", "Vous pouvez fermer cette page.");
        assert!(page.len() > page.chars().count());
        let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
        let mut client = TcpStream::connect(listener.local_addr().unwrap()).unwrap();
        client
            .write_all(b"GET /discord/callback HTTP/1.1\r\n\r\n")
            .unwrap();
        client.shutdown(Shutdown::Write).unwrap();
        let (server_side, _) = listener.accept().unwrap();
        read_redirect_target(server_side, &page);
        let mut response = String::new();
        client.read_to_string(&mut response).unwrap();
        assert_eq!(response, expected_response("200 OK", &page));
        assert!(response.contains(&format!("Content-Length: {}\r\n", page.len())));
    }

    #[test]
    fn escape_html_rende_innocui_i_caratteri_speciali() {
        assert_eq!(
            escape_html(r#"<script>alert("x") & </script>"#),
            "&lt;script&gt;alert(&quot;x&quot;) &amp; &lt;/script&gt;"
        );
        // `&` per primo: le entità già presenti non diventano markup.
        assert_eq!(escape_html("&lt;b&gt;"), "&amp;lt;b&amp;gt;");
        // L'apostrofo resta com'è: nella pagina i testi non stanno in attributi.
        assert_eq!(escape_html("l'accesso"), "l'accesso");
        assert_eq!(escape_html("Accès réussi"), "Accès réussi");
        assert_eq!(escape_html(""), "");
    }

    #[test]
    fn pagina_finale_con_titolo_e_messaggio_resi_innocui() {
        let page = completed_page(
            "<img src=x onerror=alert(1)>",
            "</p><script>fetch(\"http://evil\")</script>",
        );
        assert!(!page.contains("<img"));
        assert!(!page.contains("<script"));
        assert!(page.contains("<title>&lt;img src=x onerror=alert(1)&gt;</title>"));
        assert!(
            page.contains(r#"<h1 style="font-weight:600">&lt;img src=x onerror=alert(1)&gt;</h1>"#)
        );
        assert!(page.contains(
            "<p>&lt;/p&gt;&lt;script&gt;fetch(&quot;http://evil&quot;)&lt;/script&gt;</p>"
        ));
        assert!(page.starts_with("<!doctype html><html><meta charset=\"utf-8\">"));
    }

    #[test]
    fn pagina_finale_con_testi_normali() {
        let page = completed_page("Accesso completato", "Puoi chiudere questa scheda.");
        assert_eq!(page.matches("Accesso completato").count(), 2);
        assert!(page.contains("<p>Puoi chiudere questa scheda.</p>"));
        assert!(page.ends_with("</main></body></html>"));
    }
}

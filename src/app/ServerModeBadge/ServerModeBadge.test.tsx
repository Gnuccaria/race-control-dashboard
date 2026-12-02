import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import ServerModeBadge from './ServerModeBadge';

describe('ServerModeBadge', () => {
  it('con il server locale mostra «SERVER LOCALE» e l\'indirizzo', () => {
    render(<ServerModeBadge serverMode="local" />);
    expect(screen.getByRole('status')).toHaveTextContent(/SERVER LOCALE|LOCAL SERVER|SERVEUR LOCAL|LOKALER SERVER/);
    expect(screen.getByRole('status')).toHaveAttribute('data-server-mode', 'local');
  });

  it('con il server di produzione mostra l\'etichetta rossa dei dati reali', () => {
    render(<ServerModeBadge serverMode="online" />);
    expect(screen.getByRole('status')).toHaveTextContent(/PRODUZIONE · dati reali|PRODUCTION · live data|PRODUCTION · données réelles|PRODUKTION · echte Daten/);
    expect(screen.getByRole('status')).toHaveClass('online');
  });

  it('senza modalità (npm run dev, test) non mostra niente', () => {
    const { container } = render(<ServerModeBadge serverMode={undefined} />);
    expect(container).toBeEmptyDOMElement();
  });
});

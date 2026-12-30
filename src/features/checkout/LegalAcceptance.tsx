import { Link } from 'react-router-dom';
import { CURRENT_LEGAL_VERSION } from '../../content/legal';

function LegalLink({ page, children }: { page: string; children: string }) {
  return (
    <Link
      to={`/legal/${CURRENT_LEGAL_VERSION}/${page}`}
      target="_blank"
      rel="noopener noreferrer"
      onClick={(event) => event.stopPropagation()}
      className="font-medium text-fg underline hover:text-accent"
    >
      {children}
    </Link>
  );
}

/**
 * Aceite explícito dos documentos — a transação depende de contrato e obrigação
 * legal, não de consentimento, por isso "ciência" na Política de Privacidade e
 * não "consinto".
 */
export function LegalAcceptance({ checked, onChange }: { checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <label className="flex items-start gap-3 cursor-pointer rounded-lg border border-line px-3.5 py-3 hover:border-line-strong transition-colors">
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} className="mt-0.5 accent-accent" />
      <span className="text-xs text-fg-soft">
        Li e concordo com os <LegalLink page="terms-of-service">Termos de Uso</LegalLink> e a{' '}
        <LegalLink page="refund-policy">Política de Reembolso</LegalLink>, e declaro ter ciência da{' '}
        <LegalLink page="privacy-policy">Política de Privacidade</LegalLink>.
      </span>
    </label>
  );
}

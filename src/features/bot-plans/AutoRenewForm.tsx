import { useEffect, useRef, useState } from 'react';
import { CardForm } from '../checkout/CardForm';
import { LegalAcceptance } from '../checkout/LegalAcceptance';
import { formatMoney, paymentsApi } from '../checkout/api';
import { useMercadoPago } from '../checkout/useMercadoPago';
import { formatDay, plansApi, type Contract } from './api';

/** Os dados do cartão ficam nos campos do provedor; daqui só sai a referência de uso único. */
export function AutoRenewForm({ contract, onDone, onClose }: { contract: Contract; onDone: () => void; onClose: () => void }) {
  const [publicKey, setPublicKey] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [accepted, setAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const { mp, error: sdkError } = useMercadoPago(publicKey);
  // Cada tentativa tem um token novo, então precisa de uma chave nova.
  const attempt = useRef(0);
  const session = useRef(crypto.randomUUID());

  useEffect(() => { paymentsApi.config().then((config) => setPublicKey(config.publicKey)).catch(() => setError('Pagamento com cartão indisponível no momento.')); }, []);

  return (
    <div className="border border-line rounded-lg p-4 mt-4 flex flex-col gap-4 max-w-md">
      <p className="text-sm text-fg-muted">
        Nada é cobrado agora. A partir de {formatDay(contract.periodEnd)}, {formatMoney(contract.nextAmountCents ?? 0)} por {contract.interval === 'year' ? 'ano' : 'mês'} neste cartão, até você desligar.
      </p>
      <label className="text-sm text-fg flex flex-col gap-1.5">E-mail da conta de pagamento
        <input required type="email" maxLength={254} autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)}
          className="bg-surface-2 border border-line rounded-lg px-3.5 py-2.5 text-fg" />
      </label>
      <LegalAcceptance checked={accepted} onChange={setAccepted} />
      {mp && <CardForm mp={mp} amountCents={contract.nextAmountCents ?? 0} recurring submitting={busy} onSubmit={(card) => {
        if (!accepted) return setError('Aceite os documentos para continuar.');
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim())) return setError('Informe um e-mail válido.');
        setBusy(true); setError(''); attempt.current += 1;
        plansApi.autoRenewOn(contract.id, {
          cardToken: card.cardToken, idempotencyKey: `${session.current}:${attempt.current}`,
          payer: { email: email.trim(), identification: { type: card.documentType, number: card.documentNumber } },
        }).then(onDone).catch((caught: Error) => { setError(caught.message); setBusy(false); });
      }} />}
      {(error || sdkError) && <p role="alert" className="text-sm text-danger">{error || sdkError}</p>}
      <button type="button" className="btn-secondary text-sm py-2 px-4 self-start" onClick={onClose}>Voltar</button>
    </div>
  );
}

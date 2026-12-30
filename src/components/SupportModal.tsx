import { useState } from 'react';
import { User } from 'firebase/auth';
import { X } from 'lucide-react';
import { createSupportTicket } from '../lib/firestoreService';

interface SupportModalProps {
  open: boolean;
  user: User | null;
  contactEmail?: string;
  contactWhatsapp?: string;
  onClose: () => void;
  onRequestSignIn: () => Promise<void>;
  onNotify: (msg: string) => void;
}

export function SupportModal({
  open,
  user,
  contactEmail,
  contactWhatsapp,
  onClose,
  onRequestSignIn,
  onNotify,
}: SupportModalProps) {
  const [subject, setSubject] = useState('');
  const [orderId, setOrderId] = useState('');
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);

  if (!open) return null;

  const handleSubmit = async () => {
    if (!user) {
      await onRequestSignIn();
      return;
    }
    if (subject.trim().length < 3 || message.trim().length < 5) {
      onNotify('Preencha o assunto e descreva sua solicitação.');
      return;
    }
    setSending(true);
    try {
      await createSupportTicket({
        userId: user.uid,
        userName: user.displayName || 'Leitor',
        userEmail: user.email || '',
        subject: subject.trim(),
        message: message.trim(),
        orderId: orderId.trim(),
      });
      setSubject('');
      setOrderId('');
      setMessage('');
      onNotify('Solicitação enviada à equipe administrativa.');
      onClose();
    } catch {
      onNotify('Não foi possível enviar a solicitação agora.');
    } finally {
      setSending(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Suporte e contato oficial"
    >
      <div className="w-full max-w-lg bg-surface border border-hairline rounded-2xl p-6 sm:p-7 space-y-5 shadow-xl">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="font-serif text-2xl font-semibold text-ink">Suporte oficial</h2>
            <p className="text-xs text-ink-muted mt-1">
              Envie comprovantes de pagamento, dúvidas sobre downloads ou solicitações à administração.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg border border-hairline hover:bg-paper cursor-pointer"
            aria-label="Fechar suporte"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {(contactEmail || contactWhatsapp) && (
          <div className="p-3.5 rounded-xl bg-paper border border-hairline text-xs text-ink-muted space-y-1">
            {contactEmail && <p>E-mail: <span className="font-mono text-ink">{contactEmail}</span></p>}
            {contactWhatsapp && <p>WhatsApp: <span className="font-mono text-ink">{contactWhatsapp}</span></p>}
          </div>
        )}

        <div className="space-y-3">
          <input
            type="text"
            maxLength={140}
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            placeholder="Assunto (ex.: Confirmação de Pix / Dúvida de leitura)"
            className="w-full px-3.5 py-2.5 text-sm bg-paper border border-hairline rounded-lg"
          />
          <input
            type="text"
            maxLength={128}
            value={orderId}
            onChange={(e) => setOrderId(e.target.value)}
            placeholder="ID do pedido (opcional)"
            className="w-full px-3.5 py-2 text-xs font-mono bg-paper border border-hairline rounded-lg"
          />
          <textarea
            rows={4}
            maxLength={2000}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="Descreva sua dúvida, solicitação ou informe dados do comprovante..."
            className="w-full px-3.5 py-2.5 text-sm bg-paper border border-hairline rounded-lg"
          />
        </div>

        <button
          type="button"
          disabled={sending}
          onClick={() => void handleSubmit()}
          className="w-full py-2.5 text-sm font-medium bg-accent text-on-accent rounded-lg hover:bg-accent-hover disabled:opacity-60 cursor-pointer"
        >
          {sending ? 'Enviando...' : user ? 'Enviar solicitação' : 'Entrar com Google para enviar'}
        </button>
      </div>
    </div>
  );
}

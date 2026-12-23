import React, { useEffect, useState, useCallback } from 'react';
import {
  collection,
  getDocs,
  setDoc,
  deleteDoc,
  doc,
  limit,
  query,
  serverTimestamp,
} from 'firebase/firestore';
import {
  X,
  ShieldCheck,
  UserPlus,
  Trash2,
  Loader2,
  AlertCircle,
  CheckCircle2,
} from 'lucide-react';
import {
  db,
  auth,
  ADMIN_EMAIL,
  sha256EmailHash,
  OperationType,
  handleFirestoreError,
} from '../firebase';

interface AllowedUserEntry {
  emailHash: string;
  email: string;
  note?: string;
}

interface AccessControlModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const EMAIL_PATTERN = /^[a-z0-9._%+\-]+@[a-z0-9.\-]+\.[a-z]{2,}$/;

export const AccessControlModal: React.FC<AccessControlModalProps> = ({
  isOpen,
  onClose,
}) => {
  const [entries, setEntries] = useState<AllowedUserEntry[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [emailInput, setEmailInput] = useState<string>('');
  const [noteInput, setNoteInput] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const loadAllowedUsers = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    const path = 'allowedUsers';
    try {
      const q = query(collection(db, path), limit(100));
      const snap = await getDocs(q);
      const list: AllowedUserEntry[] = [];
      snap.forEach((d) => {
        const data = d.data();
        if (data?.email && data?.emailHash) {
          list.push({
            emailHash: String(data.emailHash),
            email: String(data.email),
            note: data.note ? String(data.note) : undefined,
          });
        }
      });
      list.sort((a, b) => a.email.localeCompare(b.email));
      setEntries(list);
    } catch (err) {
      setErrorMsg('No se pudo cargar la lista de correos autorizados.');
      try {
        handleFirestoreError(err, OperationType.LIST, path);
      } catch {
        // Logged
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isOpen) {
      setErrorMsg(null);
      setSuccessMsg(null);
      void loadAllowedUsers();
    }
  }, [isOpen, loadAllowedUsers]);

  if (!isOpen) return null;

  const handleAddEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    const normalized = emailInput.trim().toLowerCase();
    if (!EMAIL_PATTERN.test(normalized) || normalized.length > 254) {
      setErrorMsg('Ingresa un correo electrónico de Google válido.');
      return;
    }
    if (normalized === ADMIN_EMAIL) {
      setErrorMsg('Tu correo de administrador ya tiene acceso permanente.');
      return;
    }

    const uid = auth.currentUser?.uid;
    if (!uid) {
      setErrorMsg('Sesión no disponible.');
      return;
    }

    setSubmitting(true);
    try {
      const emailHash = await sha256EmailHash(normalized);
      const docPath = `allowedUsers/${emailHash}`;
      const cleanNote = noteInput.trim().slice(0, 120);
      const payload: Record<string, any> = {
        emailHash,
        email: normalized,
        addedBy: uid,
        createdAt: serverTimestamp(),
      };
      if (cleanNote) payload.note = cleanNote;

      try {
        await setDoc(doc(db, 'allowedUsers', emailHash), payload);
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, docPath);
      }

      setEmailInput('');
      setNoteInput('');
      setSuccessMsg(`Se autorizó el acceso para ${normalized}.`);
      await loadAllowedUsers();
    } catch (err: any) {
      setErrorMsg('No se pudo agregar el correo. Verifica tu conexión y permisos.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRemove = async (entry: AllowedUserEntry) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    const docPath = `allowedUsers/${entry.emailHash}`;
    try {
      await deleteDoc(doc(db, 'allowedUsers', entry.emailHash));
      setEntries((prev) => prev.filter((item) => item.emailHash !== entry.emailHash));
      setSuccessMsg(`Acceso revocado para ${entry.email}.`);
    } catch (err) {
      setErrorMsg(`No se pudo revocar el acceso de ${entry.email}.`);
      try {
        handleFirestoreError(err, OperationType.DELETE, docPath);
      } catch {
        // Logged
      }
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-[#06140c] border border-emerald-500/35 rounded-2xl w-full max-w-lg overflow-hidden shadow-[0_0_40px_rgba(0,255,102,0.12)]">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-emerald-500/20">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="w-5 h-5 text-[#00ff66]" />
            <div>
              <h2 className="text-sm font-bold text-white">Control de Acceso</h2>
              <p className="text-[11px] text-slate-400">
                Administra qué cuentas de Google pueden entrar a la app
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4">
          {errorMsg && (
            <div className="flex items-center gap-2 bg-rose-950/70 border border-rose-800/80 rounded-lg px-3 py-2 text-xs text-rose-200">
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}
          {successMsg && (
            <div className="flex items-center gap-2 bg-emerald-950/70 border border-emerald-700/70 rounded-lg px-3 py-2 text-xs text-emerald-200">
              <CheckCircle2 className="w-4 h-4 text-[#00ff66] shrink-0" />
              <span>{successMsg}</span>
            </div>
          )}

          {/* Add Form */}
          <form onSubmit={handleAddEmail} className="space-y-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input
                type="email"
                required
                placeholder="correo@gmail.com"
                value={emailInput}
                onChange={(e) => setEmailInput(e.target.value)}
                className="bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white focus:border-[#00ff66] outline-none"
              />
              <input
                type="text"
                maxLength={120}
                placeholder="Nota opcional (ej: Equipo)"
                value={noteInput}
                onChange={(e) => setNoteInput(e.target.value)}
                className="bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white focus:border-[#00ff66] outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="w-full flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold disabled:opacity-50"
            >
              {submitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <UserPlus className="w-3.5 h-3.5" />}
              <span>Autorizar correo</span>
            </button>
          </form>

          {/* List */}
          <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
            {/* Permanent Admin */}
            <div className="flex items-center justify-between px-3 py-2.5 rounded-xl bg-emerald-950/40 border border-emerald-500/30">
              <div className="min-w-0">
                <p className="text-xs font-mono text-emerald-200 truncate">{ADMIN_EMAIL}</p>
                <p className="text-[10px] text-[#00ff66]">Administrador principal (permanente)</p>
              </div>
              <ShieldCheck className="w-4 h-4 text-[#00ff66] shrink-0" />
            </div>

            {loading ? (
              <div className="flex items-center justify-center py-6 text-xs text-slate-400 gap-2">
                <Loader2 className="w-4 h-4 animate-spin text-[#00ff66]" />
                <span>Cargando usuarios...</span>
              </div>
            ) : entries.length === 0 ? (
              <p className="text-center text-xs text-slate-500 py-4 border border-dashed border-slate-800 rounded-xl">
                Solo tú tienes acceso actualmente. Agrega correos arriba para invitar a alguien más.
              </p>
            ) : (
              entries.map((entry) => (
                <div
                  key={entry.emailHash}
                  className="flex items-center justify-between px-3 py-2 rounded-xl bg-slate-950/80 border border-slate-800"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-mono text-slate-200 truncate">{entry.email}</p>
                    {entry.note && (
                      <p className="text-[10px] text-slate-400 truncate">{entry.note}</p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRemove(entry)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-950/50 transition-colors"
                    title="Revocar acceso"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

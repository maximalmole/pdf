import React, { createContext, useContext, useEffect, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  setDoc,
  updateDoc,
  serverTimestamp,
} from 'firebase/firestore';
import {
  FileText,
  ShieldCheck,
  ShieldAlert,
  LogOut,
  Loader2,
  Lock,
} from 'lucide-react';
import {
  auth,
  db,
  googleProvider,
  ADMIN_EMAIL,
  sha256EmailHash,
  OperationType,
  handleFirestoreError,
} from '../firebase';

interface AuthContextValue {
  user: User;
  isAdmin: boolean;
  signOutUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth debe usarse dentro de AuthGate.');
  }
  return ctx;
}

type GateStatus = 'loading' | 'signed_out' | 'unauthorized' | 'unverified' | 'authorized';

async function syncUserSession(user: User) {
  const userPath = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  const safeName = (user.displayName || '').trim().slice(0, 120);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        uid: user.uid,
        displayName: safeName,
        createdAt: serverTimestamp(),
        lastLoginAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        displayName: safeName,
        lastLoginAt: serverTimestamp(),
      });
    }
  } catch (error) {
    // Use structured logger/handler; non-blocking if quota hit during login
    try {
      handleFirestoreError(
        error,
        OperationType.WRITE,
        userPath
      );
    } catch {
      // Logged with full context; don't lock out already-authorized user
    }
  }
}

export const AuthGate: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [status, setStatus] = useState<GateStatus>('loading');
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [isAdmin, setIsAdmin] = useState<boolean>(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState<boolean>(false);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setAuthError(null);
      if (!user) {
        setCurrentUser(null);
        setIsAdmin(false);
        setStatus('signed_out');
        return;
      }

      setCurrentUser(user);
      setStatus('loading');

      if (!user.email || !user.emailVerified) {
        setIsAdmin(false);
        setStatus('unverified');
        return;
      }

      const normalizedEmail = user.email.trim().toLowerCase();
      if (normalizedEmail === ADMIN_EMAIL) {
        setIsAdmin(true);
        setStatus('authorized');
        void syncUserSession(user);
        return;
      }

      // Check Firestore allowlist by SHA-256 hash of email (no existence oracle)
      try {
        const emailHash = await sha256EmailHash(normalizedEmail);
        const allowRef = doc(db, 'allowedUsers', emailHash);
        const snap = await getDoc(allowRef);
        if (snap.exists() && snap.data()?.email === normalizedEmail) {
          setIsAdmin(false);
          setStatus('authorized');
          void syncUserSession(user);
        } else {
          setIsAdmin(false);
          setStatus('unauthorized');
        }
      } catch {
        // permission-denied means not in allowlist
        setIsAdmin(false);
        setStatus('unauthorized');
      }
    });

    return () => unsubscribe();
  }, []);

  const handleGoogleSignIn = async () => {
    setAuthError(null);
    setSigningIn(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err: any) {
      const code = err?.code || '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setAuthError('Inicio de sesión cancelado.');
      } else if (code === 'auth/unauthorized-domain') {
        setAuthError(
          'Este dominio aún no está autorizado en Firebase Authentication. Agrégalo en Firebase Console > Authentication > Settings > Authorized domains.'
        );
      } else {
        setAuthError('No se pudo iniciar sesión con Google. Inténtalo de nuevo.');
      }
    } finally {
      setSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
  };

  if (status === 'loading') {
    return (
      <div className="min-h-screen matrix-grid-bg bg-[#030a06] text-emerald-100 flex flex-col items-center justify-center p-6">
        <Loader2 className="w-10 h-10 text-[#00ff66] animate-spin mb-3" />
        <p className="text-xs font-mono text-emerald-300 tracking-wide">
          Verificando sesión segura...
        </p>
      </div>
    );
  }

  if (status === 'signed_out') {
    return (
      <div className="min-h-screen matrix-grid-bg bg-[#030a06] text-slate-100 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-[#06140c]/95 border border-emerald-500/35 rounded-2xl p-8 text-center space-y-6 shadow-[0_0_40px_rgba(0,255,102,0.1)]">
          <div className="flex flex-col items-center gap-3">
            <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-[#00ff66] to-[#0a8f45] flex items-center justify-center text-[#021409] shadow-[0_0_24px_rgba(0,255,102,0.35)]">
              <FileText className="w-7 h-7 stroke-[2.4]" />
            </div>
            <div>
              <h1 className="text-2xl font-bold font-mono text-white">
                <span className="text-[#00ff66] matrix-text-glow">Lunaider</span>{' '}
                <span className="text-emerald-100">PDF Editor</span>
              </h1>
              <p className="text-xs text-slate-400 mt-1 flex items-center justify-center gap-1.5">
                <Lock className="w-3.5 h-3.5 text-[#00ff66]" />
                <span>Acceso privado con cuenta de Google autorizada</span>
              </p>
            </div>
          </div>

          {authError && (
            <div className="bg-rose-950/70 border border-rose-800/80 rounded-xl px-3.5 py-2.5 text-xs text-rose-200 text-left">
              {authError}
            </div>
          )}

          <button
            type="button"
            disabled={signingIn}
            onClick={handleGoogleSignIn}
            className="w-full flex items-center justify-center gap-3 px-5 py-3 rounded-xl bg-[#00ff66] hover:bg-[#34ff85] text-[#021409] font-bold text-sm transition-all shadow-[0_0_20px_rgba(0,255,102,0.25)] disabled:opacity-50"
          >
            {signingIn ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <ShieldCheck className="w-4 h-4" />
            )}
            <span>{signingIn ? 'Conectando...' : 'Continuar con Google'}</span>
          </button>

          <p className="text-[11px] text-slate-500 leading-relaxed">
            Solo las cuentas autorizadas por el administrador pueden ingresar. Tus archivos PDF se procesan directamente en tu navegador.
          </p>
        </div>
      </div>
    );
  }

  if ((status === 'unauthorized' || status === 'unverified') && currentUser) {
    return (
      <div className="min-h-screen matrix-grid-bg bg-[#030a06] text-slate-100 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-[#06140c]/95 border border-rose-500/40 rounded-2xl p-8 text-center space-y-5 shadow-[0_0_30px_rgba(244,63,94,0.12)]">
          <div className="w-12 h-12 mx-auto rounded-xl bg-rose-950/80 border border-rose-700/60 flex items-center justify-center text-rose-400">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-lg font-bold text-white">
              {status === 'unverified' ? 'Correo no verificado' : 'Acceso no autorizado'}
            </h1>
            <p className="text-xs text-slate-400 leading-relaxed">
              {status === 'unverified'
                ? 'Tu cuenta de Google debe tener el correo verificado para acceder.'
                : 'La cuenta con la que iniciaste sesión no tiene permiso para usar Lunaider PDF Editor.'}
            </p>
            <p className="text-xs font-mono text-emerald-300 bg-slate-950 border border-slate-800 rounded-lg px-3 py-1.5 inline-block mt-2">
              {currentUser.email || 'Sin correo'}
            </p>
          </div>
          <p className="text-[11px] text-slate-500">
            Si necesitas acceso, pídele al administrador que autorice este correo desde el panel de usuarios.
          </p>
          <button
            type="button"
            onClick={handleSignOut}
            className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-semibold border border-slate-700 transition-colors"
          >
            <LogOut className="w-4 h-4" />
            <span>Cerrar sesión y probar otra cuenta</span>
          </button>
        </div>
      </div>
    );
  }

  if (!currentUser) return null;

  return (
    <AuthContext.Provider value={{ user: currentUser, isAdmin, signOutUser: handleSignOut }}>
      {children}
    </AuthContext.Provider>
  );
};

'use client';

import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Image from 'next/image';
import Link from 'next/link';
import { useAuthStore } from '@/hooks/use-auth-store';
import type { User } from '@/types';

function AuthorizeContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { login: setStoreUser } = useAuthStore();

  const [sessionUser, setSessionUser] = useState<User | null>(null);
  const [checkingSession, setCheckingSession] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const clientId = searchParams.get('client_id') || 'mcp-default-client';
  const redirectUri = searchParams.get('redirect_uri') || '';
  const responseType = searchParams.get('response_type') || 'code';
  const codeChallenge = searchParams.get('code_challenge') || '';
  const codeChallengeMethod = searchParams.get('code_challenge_method') || 'S256';
  const state = searchParams.get('state') || '';

  const currentAuthorizeUrl = (() => {
    const query = searchParams.toString();
    return query ? `/oauth/authorize?${query}` : '/oauth/authorize';
  })();

  useEffect(() => {
    let active = true;

    async function checkSession() {
      try {
        const res = await fetch('/api/oauth/authorize', {
          method: 'GET',
          cache: 'no-store',
        });
        const data = (await res.json()) as {
          authenticated: boolean;
          user: User | null;
        };

        if (!active) return;

        if (!data.authenticated || !data.user) {
          router.replace(
            `/login?callbackUrl=${encodeURIComponent(currentAuthorizeUrl)}`,
          );
          return;
        }

        setStoreUser(data.user);
        setSessionUser(data.user);
      } catch {
        if (!active) return;
        setErrorMessage('Gagal memeriksa sesi login.');
      } finally {
        if (active) setCheckingSession(false);
      }
    }

    checkSession();
    return () => {
      active = false;
    };
  }, [currentAuthorizeUrl, router, setStoreUser]);

  const paramError = (() => {
    if (!redirectUri) return 'Parameter redirect_uri tidak ditemukan.';
    try {
      const parsed = new URL(redirectUri);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return 'Protocol redirect_uri harus http atau https.';
      }
    } catch {
      return 'Format redirect_uri tidak valid.';
    }
    if (responseType !== 'code') {
      return "Parameter response_type harus bernilai 'code'.";
    }
    if (!codeChallenge) {
      return 'Parameter code_challenge (PKCE) wajib disertakan.';
    }
    if (codeChallengeMethod !== 'S256') {
      return "Parameter code_challenge_method harus 'S256'.";
    }
    return null;
  })();

  const redirectHost = (() => {
    try {
      return new URL(redirectUri).host;
    } catch {
      return redirectUri;
    }
  })();

  const handleAuthorize = async () => {
    if (paramError) return;
    setSubmitting(true);
    setErrorMessage(null);
    try {
      const res = await fetch('/api/oauth/authorize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          client_id: clientId,
          redirect_uri: redirectUri,
          response_type: responseType,
          code_challenge: codeChallenge,
          code_challenge_method: codeChallengeMethod,
          state: state || undefined,
        }),
      });

      const data = (await res.json()) as {
        redirectTo?: string;
        error?: string;
      };

      if (res.status === 401) {
        router.replace(
          `/login?callbackUrl=${encodeURIComponent(currentAuthorizeUrl)}`,
        );
        return;
      }

      if (!res.ok || !data.redirectTo) {
        setErrorMessage(data.error || 'Gagal memberikan otorisasi.');
        return;
      }

      window.location.assign(data.redirectTo);
    } catch {
      setErrorMessage('Terjadi kesalahan jaringan saat memproses otorisasi.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeny = () => {
    if (!redirectUri || paramError) {
      router.push('/dashboard');
      return;
    }
    const target = new URL(redirectUri);
    target.searchParams.set('error', 'access_denied');
    if (state) target.searchParams.set('state', state);
    window.location.assign(target.toString());
  };

  if (checkingSession) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="flex flex-col items-center gap-3 text-on-surface-variant">
          <span className="material-symbols-outlined animate-spin text-3xl text-primary">
            progress_activity
          </span>
          <p className="text-sm">Memeriksa sesi akun...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full max-w-md relative z-10">
      <div className="text-center mb-6">
        <div className="flex justify-center items-center gap-3 mb-2">
          <Image
            src="/logo.png"
            alt="Koding Keliling"
            width={44}
            height={44}
            className="rounded-xl object-contain"
          />
          <div className="text-left">
            <h1 className="text-xl font-bold text-primary tracking-tight leading-none">
              Finance Reporting MCP
            </h1>
            <p className="text-xs text-on-surface-variant">
              Otorisasi Akses AI Assistant
            </p>
          </div>
        </div>
      </div>

      <div className="bg-surface-container-lowest border border-outline-variant rounded-2xl p-6 md:p-7 shadow-sm space-y-5">
        {paramError ? (
          <div className="space-y-4">
            <div className="bg-error-container text-on-error-container rounded-xl p-4 text-sm">
              <p className="font-semibold mb-1">Permintaan OAuth Tidak Valid</p>
              <p>{paramError}</p>
            </div>
            <Link
              href="/dashboard"
              className="w-full inline-flex items-center justify-center py-2.5 px-4 rounded-xl bg-primary text-on-primary text-sm font-semibold"
            >
              Kembali ke Dashboard
            </Link>
          </div>
        ) : (
          <>
            <header className="space-y-1">
              <h2 className="text-lg font-semibold text-on-surface">
                Izinkan akses ke laporan keuangan?
              </h2>
              <p className="text-sm text-on-surface-variant">
                Klien MCP (<span className="font-mono text-xs">{clientId}</span>)
                meminta akses untuk terhubung melalui{' '}
                <span className="font-medium text-on-surface">
                  {redirectHost}
                </span>
                .
              </p>
            </header>

            {sessionUser && (
              <div className="bg-surface border border-outline-variant rounded-xl p-3.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs uppercase tracking-wider text-on-surface-variant font-semibold">
                    Masuk sebagai
                  </p>
                  <p className="text-sm font-semibold text-on-surface truncate">
                    {sessionUser.name || sessionUser.email}
                  </p>
                  <p className="text-xs text-on-surface-variant truncate">
                    {sessionUser.email} ({sessionUser.role})
                  </p>
                </div>
                <Link
                  href={`/login?callbackUrl=${encodeURIComponent(currentAuthorizeUrl)}`}
                  className="text-xs font-semibold text-secondary hover:underline shrink-0"
                >
                  Ganti akun
                </Link>
              </div>
            )}

            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-on-surface-variant">
                Hak akses yang diberikan
              </p>
              <ul className="space-y-2 text-sm text-on-surface">
                <li className="flex items-start gap-2.5">
                  <span className="material-symbols-outlined text-secondary text-lg">
                    receipt_long
                  </span>
                  <span>
                    Membaca daftar laporan keuangan sesuai hak akses peran Anda
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="material-symbols-outlined text-secondary text-lg">
                    analytics
                  </span>
                  <span>
                    Melihat ringkasan pemasukan, pengeluaran, dan laba/rugi
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="material-symbols-outlined text-secondary text-lg">
                    add_circle
                  </span>
                  <span>Membuat laporan keuangan baru atas nama akun Anda</span>
                </li>
              </ul>
            </div>

            {errorMessage && (
              <div className="bg-error-container text-on-error-container rounded-xl p-3 text-sm">
                {errorMessage}
              </div>
            )}

            <div className="flex gap-3 pt-1">
              <button
                type="button"
                onClick={handleDeny}
                disabled={submitting}
                className="flex-1 py-2.5 px-4 rounded-xl border border-outline-variant text-on-surface text-sm font-semibold hover:bg-surface transition-colors disabled:opacity-60"
              >
                Tolak
              </button>
              <button
                type="button"
                onClick={handleAuthorize}
                disabled={submitting}
                className="flex-1 py-2.5 px-4 rounded-xl bg-primary text-on-primary text-sm font-bold hover:bg-primary-container transition-all active:scale-[0.98] disabled:opacity-60"
              >
                {submitting ? 'Memproses...' : 'Izinkan Akses'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export default function OAuthAuthorizePage() {
  return (
    <main className="min-h-screen flex items-center justify-center bg-background px-4 py-12 relative overflow-hidden">
      <div className="absolute inset-0 -z-10 opacity-[0.04] pointer-events-none">
        <div className="w-full h-full bg-[radial-gradient(#16a34a_0.5px,transparent_0.5px)] bg-[length:24px_24px]"></div>
      </div>
      <Suspense fallback={<div>Memuat halaman otorisasi...</div>}>
        <AuthorizeContent />
      </Suspense>
    </main>
  );
}

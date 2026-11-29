import {mapAuthErrorCode} from './auth-client.js';
const SESSION_KEY = 'din-brief-studio.cloudSession.v1';
export const authError = code => Object.assign(new Error(code), {code});

export function accountErrorMessage(error) {
  const messages = {
    'auth/invalid-credential': 'E-Mail oder Passwort ist nicht korrekt.',
    'auth/email-already-in-use': 'Für diese E-Mail-Adresse gibt es bereits ein Konto.',
    'auth/weak-password': 'Bitte ein Passwort mit mindestens sechs Zeichen wählen.',
    'auth/invalid-email': 'Bitte eine gültige E-Mail-Adresse eingeben.',
    'auth/too-many-requests': 'Zu viele Versuche. Bitte später noch einmal versuchen.',
    'auth/user-disabled': 'Dieses Konto wurde deaktiviert. Deine lokale Ablage bleibt erhalten.',
    'auth/network-request-failed': 'Keine Verbindung zum Konto. Du kannst lokal weiterarbeiten.',
    'auth/requires-recent-login': 'Bitte erneut anmelden. Deine lokalen Änderungen bleiben erhalten.',
    'auth/operation-not-allowed': 'Die Kontoanmeldung ist zurzeit nicht freigeschaltet.',
    'auth/session-storage-failed': 'Die Anmeldung konnte auf diesem PC nicht geschützt gespeichert werden. Bitte ohne „Angemeldet bleiben“ erneut anmelden.',
    'auth/cancelled':'Der vorherige Anmeldevorgang wurde beendet.',
  };
  return messages[error?.code] || 'Der Vorgang konnte nicht abgeschlossen werden. Bitte später erneut versuchen.';
}

export async function createCloudAuth(config, {nativeApi, storage = globalThis.sessionStorage, fetcher = globalThis.fetch, now = Date.now} = {}) {
  let session = null, refreshPromise = null, epoch=0;
  const listeners = new Set();
  const publicUser = () => session ? {uid: session.uid, email: session.email, emailVerified: session.emailVerified} : null;
  const emit = () => {for (const callback of listeners) callback(publicUser());};
  async function remember() {
    try {
      if (nativeApi?.saveSession) await nativeApi.saveSession(session?.remember ? session : null);
      else if (session?.remember) storage?.setItem(SESSION_KEY, JSON.stringify(session));
      else storage?.removeItem(SESSION_KEY);
    } catch {throw authError('auth/session-storage-failed');}
  }
  try {
    const saved = nativeApi?.loadSession ? await nativeApi.loadSession() : JSON.parse(storage?.getItem(SESSION_KEY) || 'null');
    if (saved && typeof saved.uid === 'string' && typeof saved.refreshToken === 'string' && saved.refreshToken && typeof saved.idToken === 'string' && Number.isFinite(saved.expiresAt)) session = saved;
  } catch { /* An unreadable Windows session never blocks the local workspace. */ }
  async function request(action, body) {
    let response;
    const base = config.emulators ? `${config.emulators.auth}/identitytoolkit.googleapis.com/v1/` : 'https://identitytoolkit.googleapis.com/v1/';
    try {response = await fetcher(`${base}${action}?key=${encodeURIComponent(config.apiKey)}`, {method: 'POST', headers: {'Content-Type': 'application/json', 'X-Firebase-Locale': 'de'}, body: JSON.stringify(body), signal: AbortSignal.timeout(20000)});}
    catch {throw authError('auth/network-request-failed');}
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const message = data.error?.message || '';
      if (/TOKEN_EXPIRED|INVALID_ID_TOKEN|CREDENTIAL_TOO_OLD|USER_NOT_FOUND|INVALID_REFRESH_TOKEN/.test(message)) throw authError('auth/requires-recent-login');
      throw authError(mapAuthErrorCode(message));
    }
    return data;
  }
  function tokenClaims(token) {
    try {const part = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'); return JSON.parse(atob(part));} catch {return {};}
  }
  async function authenticate(action, email, password, rememberLogin) {
    const operation=++epoch;
    const data = await request(action, {email: email.trim(), password, returnSecureToken: true});
    if(operation!==epoch)throw authError('auth/cancelled');
    if (!data.localId || !data.idToken || !data.refreshToken) throw authError('auth/internal-error');
    const previous = session;
    session = {uid: data.localId, email: data.email, emailVerified: tokenClaims(data.idToken).email_verified === true, idToken: data.idToken, refreshToken: data.refreshToken, expiresAt: now() + Number(data.expiresIn) * 1000, remember: rememberLogin};
    try {await remember();} catch (error) {if(operation===epoch)session = previous; throw error;}
    if(operation!==epoch)throw authError('auth/cancelled');
    emit(); return publicUser();
  }
  async function getIdToken(force = false) {
    if (!session) throw authError('auth/requires-recent-login');
    if (!force && session.expiresAt > now() + 60000) return session.idToken;
    if (refreshPromise) return refreshPromise;
    const original = session;
    refreshPromise = (async () => {
      const base = config.emulators ? `${config.emulators.auth}/securetoken.googleapis.com/v1/token` : 'https://securetoken.googleapis.com/v1/token';
      let response;
      try {response = await fetcher(`${base}?key=${encodeURIComponent(config.apiKey)}`, {method: 'POST', headers: {'Content-Type': 'application/x-www-form-urlencoded'}, body: new URLSearchParams({grant_type: 'refresh_token', refresh_token: original.refreshToken}), signal: AbortSignal.timeout(20000)});}
      catch {throw authError('auth/network-request-failed');}
      const data = await response.json().catch(() => ({}));
      if (response.status === 429) throw authError('auth/too-many-requests');
      if (response.status >= 500) throw authError('auth/network-request-failed');
      if (!response.ok || !data.id_token || data.user_id !== original.uid) throw authError('auth/requires-recent-login');
      if (session !== original) throw authError('auth/requires-recent-login');
      session = {...original, idToken: data.id_token, refreshToken: data.refresh_token || original.refreshToken, expiresAt: now() + Number(data.expires_in) * 1000, emailVerified: tokenClaims(data.id_token).email_verified === true};
      await remember(); emit(); return session.idToken;
    })().finally(() => {refreshPromise = null;});
    return refreshPromise;
  }
  return {
    get currentUser() {return publicUser();},
    subscribe(callback) {listeners.add(callback); return () => listeners.delete(callback);},
    signIn: (email, password, rememberLogin = true) => authenticate('accounts:signInWithPassword', email, password, rememberLogin),
    register: (email, password, rememberLogin = true) => authenticate('accounts:signUp', email, password, rememberLogin),
    async signOut() {const operation=++epoch,previous = session; session = null; try {await remember();} catch (error) {if(operation===epoch)session = previous; throw error;} if(operation===epoch)emit();},
    async sendVerification() {await request('accounts:sendOobCode', {requestType: 'VERIFY_EMAIL', idToken: await getIdToken()});},
    async resetPassword(email) {await request('accounts:sendOobCode', {requestType: 'PASSWORD_RESET', email: email.trim()});},
    async refreshUser() {
      const data = await request('accounts:lookup', {idToken: await getIdToken(true)});
      if (data.users?.[0]?.localId !== session?.uid) throw authError('auth/requires-recent-login');
      session.emailVerified = data.users[0].emailVerified === true; await remember(); emit(); return publicUser();
    },
    async reauthenticate(password) {if (!session) throw authError('auth/requires-recent-login'); return authenticate('accounts:signInWithPassword', session.email, password, session.remember);},
    async deleteAccount() {const operation=++epoch;await request('accounts:delete', {idToken: await getIdToken()});if(operation!==epoch)return;session = null; await remember();if(operation===epoch)emit();},
    getIdToken,
  };
}

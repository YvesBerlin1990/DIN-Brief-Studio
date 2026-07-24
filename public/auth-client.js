const AUTH_SESSION_KEY = "din-brief-studio.authSession.v1";

export function createAuthClient(config) {
  return {
    apiKey: String(config?.apiKey || ""),
    currentUser: null,
    initialized: false,
    listeners: new Set(),
  };
}

export function onAuthStateChanged(auth, callback) {
  auth.listeners.add(callback);
  if (!auth.initialized) {
    auth.initialized = true;
    auth.currentUser = readStoredUser();
  }
  queueMicrotask(() => callback(auth.currentUser));
  return () => auth.listeners.delete(callback);
}

export async function signInWithEmailAndPassword(auth, email, password) {
  const response = await requestAuthentication(auth, "accounts:signInWithPassword", {
    email,
    password,
    returnSecureToken: true,
  });
  const user = persistAuthenticatedUser(response);
  updateCurrentUser(auth, user);
  return { user };
}

export async function createUserWithEmailAndPassword(auth, email, password) {
  const response = await requestAuthentication(auth, "accounts:signUp", {
    email,
    password,
    returnSecureToken: true,
  });
  const user = persistAuthenticatedUser(response);
  updateCurrentUser(auth, user);
  return { user };
}

export async function signOut(auth) {
  removeStoredUser();
  updateCurrentUser(auth, null);
}

export function mapAuthErrorCode(message) {
  const code = String(message || "").split(" : ")[0];
  if (["INVALID_LOGIN_CREDENTIALS", "EMAIL_NOT_FOUND", "INVALID_PASSWORD"].includes(code)) {
    return "auth/invalid-credential";
  }
  if (code === "EMAIL_EXISTS") return "auth/email-already-in-use";
  if (code === "WEAK_PASSWORD") return "auth/weak-password";
  if (code === "INVALID_EMAIL" || code === "MISSING_EMAIL") return "auth/invalid-email";
  if (code === "OPERATION_NOT_ALLOWED") return "auth/operation-not-allowed";
  if (code === "TOO_MANY_ATTEMPTS_TRY_LATER") return "auth/too-many-requests";
  if (code === "USER_DISABLED") return "auth/user-disabled";
  if (code === "MISSING_PASSWORD") return "auth/missing-password";
  return "auth/internal-error";
}

async function requestAuthentication(auth, action, payload) {
  if (!auth.apiKey) throw authError("auth/invalid-api-key");

  let response;
  try {
    response = await fetch(`https://identitytoolkit.googleapis.com/v1/${action}?key=${encodeURIComponent(auth.apiKey)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  } catch {
    throw authError("auth/network-request-failed");
  }

  let data = {};
  try {
    data = await response.json();
  } catch {
    throw authError("auth/internal-error");
  }

  if (!response.ok) {
    throw authError(mapAuthErrorCode(data?.error?.message));
  }
  return data;
}

function persistAuthenticatedUser(response) {
  const user = {
    uid: String(response?.localId || ""),
    email: String(response?.email || ""),
  };
  if (!user.uid) throw authError("auth/internal-error");
  try {
    localStorage.setItem(AUTH_SESSION_KEY, JSON.stringify(user));
  } catch {
    // Die Anmeldung funktioniert auch dann für die aktuelle Sitzung.
  }
  return user;
}

function readStoredUser() {
  try {
    const stored = JSON.parse(localStorage.getItem(AUTH_SESSION_KEY) || "null");
    if (!stored?.uid) return null;
    return {
      uid: String(stored.uid),
      email: String(stored.email || ""),
    };
  } catch {
    return null;
  }
}

function removeStoredUser() {
  try {
    localStorage.removeItem(AUTH_SESSION_KEY);
  } catch {
    // Ohne verfügbaren Browserspeicher ist nichts weiter zu entfernen.
  }
}

function updateCurrentUser(auth, user) {
  auth.currentUser = user;
  auth.listeners.forEach((listener) => queueMicrotask(() => listener(user)));
}

function authError(code) {
  const error = new Error(code);
  error.code = code;
  return error;
}

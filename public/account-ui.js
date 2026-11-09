import {accountErrorMessage} from './cloud-auth.js';
import {syncErrorMessage} from './cloud-transport.js';
export function createAccountUI({auth, manager, getDocuments, getScope, beforeAccountChange, goLocal, copyWorkspace, confirm, onConflict, refreshWorkspace}) {
  const el = id => document.getElementById(id);
  let mode = 'login', busy = false, dirty = false, userKey = '', listKey = '', conflictKey = '';
  const categories = {contacts: 'syncContacts', snippets: 'syncSnippets', letterheads: 'syncLetterheads', words: 'syncWords'};
  el('accountDialog').addEventListener('close',()=>{for(const id of ['accountPassword','accountPasswordConfirm','deleteAccountPassword'])el(id).value='';});
  function modeChanged(next) {
    mode = next; el('accountPasswordConfirmField').hidden = mode !== 'register'; el('accountPassword').autocomplete = mode === 'register' ? 'new-password' : 'current-password';
    el('accountPassword').minLength = mode === 'register' ? 6 : 1;
    el('accountPasswordConfirm').required = mode === 'register'; el('accountSubmit').textContent = mode === 'register' ? 'Konto erstellen' : 'Anmelden';
    el('accountModeLogin').setAttribute('aria-pressed', String(mode === 'login')); el('accountModeRegister').setAttribute('aria-pressed', String(mode === 'register'));
    el('accountMessage').textContent = ''; el('accountPassword').value = ''; el('accountPasswordConfirm').value = '';
  }
  async function action(callback, success = '') {
    if (busy) return; busy = true; el('accountMessage').textContent = '';
    el('accountDialog').querySelectorAll('button,input').forEach(control => {if (!control.hasAttribute('data-close-dialog')) control.disabled = true;});
    try {const completed=await callback(); if (success&&completed!==false) el('accountMessage').textContent = success;}
    catch (error) {el('accountMessage').textContent = error.code?.startsWith('auth/') ? accountErrorMessage(error) : error.code?.startsWith('sync/')?syncErrorMessage(error):error.message || 'Der Vorgang konnte nicht abgeschlossen werden.';}
    finally {busy = false; el('accountDialog').querySelectorAll('button,input').forEach(control => {control.disabled = false;}); refresh();}
  }
  el('accountModeLogin').addEventListener('click', () => modeChanged('login'));
  el('accountModeRegister').addEventListener('click', () => modeChanged('register'));
  el('accountLoginForm').addEventListener('submit', event => {
    event.preventDefault();
    if (mode === 'register' && el('accountPassword').value !== el('accountPasswordConfirm').value) {el('accountMessage').textContent = 'Die beiden Passwörter stimmen nicht überein.'; return;}
    const email=el('accountEmailInput').value,password=el('accountPassword').value,remember=el('accountRemember').checked,creating=mode==='register';
    void action(async () => {
      await beforeAccountChange();
      try {await auth[creating ? 'register' : 'signIn'](email,password,remember);}
      finally {el('accountPassword').value = ''; el('accountPasswordConfirm').value = ''; manager.setAccount(auth.currentUser?.uid);}
      if (creating) {await auth.sendVerification(); el('accountMessage').textContent = 'Das Konto ist erstellt. Bitte bestätige deine E-Mail-Adresse über die zugesandte Nachricht.';}
    });
  });
  el('accountResetPassword').addEventListener('click', () => {if (!el('accountEmailInput').value.trim()) {el('accountMessage').textContent = 'Bitte zuerst deine E-Mail-Adresse eingeben.'; return;} void action(() => auth.resetPassword(el('accountEmailInput').value), 'Falls ein Konto für diese Adresse besteht, erhältst du eine E-Mail zum Zurücksetzen des Passworts.');});
  el('accountVerify').addEventListener('click', () => void action(() => auth.sendVerification(), 'Die Nachricht wurde versendet. Bitte auch im Spamordner nachsehen.'));
  el('accountRefresh').addEventListener('click', () => void action(async () => {await auth.refreshUser(); manager.setAccount(auth.currentUser?.uid);}, 'Kontostatus aktualisiert.'));
  el('accountGoLocal').addEventListener('click', () => void action(async () => {await beforeAccountChange(); await goLocal();}, 'Du arbeitest jetzt in deiner lokalen Ablage.'));
  el('syncSettings').addEventListener('input', () => {dirty = true;});
  el('syncSaveSelection').addEventListener('click', () => void action(async () => {
    await manager.configure({enabled: el('syncEnabled').checked, selectedDocuments: [...el('syncDocumentList').querySelectorAll('input:checked')].map(input => input.value), categories: Object.fromEntries(Object.entries(categories).map(([key, id]) => [key, el(id).checked]))}); dirty = false;
  }, 'Auswahl gespeichert.'));
  el('syncNow').addEventListener('click', () => {void manager.syncNow();refresh();});
  el('copyLocalToAccount').addEventListener('click', () => void action(async () => {
    if (!await confirm({title: 'Lokale Daten ins Konto kopieren?', message: 'Die Daten deiner lokalen Ablage werden als zusätzliche Kopien in die Ablage dieses Kontos übernommen. Die Originale bleiben erhalten. Welche Daten online abgeglichen werden, bestimmt deine Auswahl.', acceptLabel: 'Kopien übernehmen'})) return false;
    await copyWorkspace('local', getScope()); listKey = ''; refreshWorkspace();
  }, 'Lokale Daten als Kopien übernommen. Bitte die Auswahl für den Abgleich prüfen.'));
  el('copyAccountToLocal').addEventListener('click', () => void action(async () => {
    if (!await confirm({title: 'Kontodaten lokal kopieren?', message: 'Die Briefe und weiteren Daten dieses Kontos werden zusätzlich in deiner lokalen Ablage auf diesem PC gespeichert. Dort kannst du ohne Konto weiterarbeiten.', acceptLabel: 'Lokal kopieren'})) return false;
    await copyWorkspace(getScope(), 'local');
  }, 'Kopien sind in deiner lokalen Ablage gespeichert.'));
  el('eraseCloudCopies').addEventListener('click', () => void action(async () => {
    if (!await confirm({title: 'Alle Online-Kopien entfernen?', message: 'Alle abgeglichenen Briefe, Adressen und Dateien dieses Kontos werden aus dem Online-Speicher entfernt. Die Daten auf diesem PC bleiben erhalten. Auf anderen PCs werden entfernte Briefe zur Sicherheit in den Papierkorb verschoben. Der Abgleich wird auf diesem PC ausgeschaltet.', acceptLabel: 'Online-Kopien entfernen'})) return;
    await manager.eraseCloud(); dirty = false;
  }));
  el('deleteAccountForm').addEventListener('submit', event => {
    event.preventDefault(); void action(async () => {
      if (!await confirm({title: 'Konto endgültig löschen?', message: 'Das Konto und seine Online-Kopien werden gelöscht. Zuvor werden die Daten dieses PCs zusätzlich in deine lokale Ablage kopiert. Du kannst damit anschließend ohne Konto weiterarbeiten.', acceptLabel: 'Konto löschen'})) return false;
      await beforeAccountChange();
      try {await auth.reauthenticate(el('deleteAccountPassword').value); await copyWorkspace(getScope(), 'local'); await manager.destroyCloud(); await auth.deleteAccount(); await goLocal();}
      finally {el('deleteAccountPassword').value = '';}
    }, 'Das Konto wurde gelöscht. Du kannst in der lokalen Ablage weiterarbeiten.');
  });
  function refresh() {
    const user = auth.currentUser, settings = manager.settings, current = user?.uid || '';
    if (current !== userKey) {dirty = false; listKey = ''; conflictKey=''; userKey = current; el('accountPassword').value = ''; el('accountPasswordConfirm').value = ''; el('deleteAccountPassword').value = '';}
    el('accountSignedOut').hidden = Boolean(user); el('accountSignedIn').hidden = !user;
    el('accountCurrentEmail').textContent = user?.email || '';
    el('accountVerification').hidden = !user || user.emailVerified;
    el('syncNow').disabled = busy || manager.isBusy() || !user?.emailVerified || !settings.enabled;
    el('syncSaveSelection').disabled = busy || !user;
    el('accountRememberHint').textContent = globalThis.desktopBridge ? 'Windows schützt die gespeicherte Anmeldung. Dein Passwort wird nicht gespeichert.' : 'Im Browser bleibt die Anmeldung für diese Tab-Sitzung erhalten. Dein Passwort wird nicht gespeichert.';
    if (!dirty) {
      el('syncEnabled').checked = settings.enabled;
      for (const [key, id] of Object.entries(categories)) el(id).checked = settings.categories[key];
      const documents = getDocuments(), key = JSON.stringify([current, documents.map(item => [item.id, item.title, Boolean(item.deletedAt)]), Object.values(settings.entries).filter(item => item.kind === 'document').map(item => [item.id, item.enabled])]);
      if (key !== listKey) {
        listKey = key; el('syncDocumentList').replaceChildren();
        for (const item of documents) {
          const label = document.createElement('label'); label.className = 'account-check'; const input = document.createElement('input'); input.type = 'checkbox'; input.value = item.id;
          input.checked = Object.values(settings.entries).some(entry => entry.kind === 'document' && entry.id === item.id && entry.enabled);
          const text = document.createElement('span'); text.textContent = item.title + (item.deletedAt ? ' (Papierkorb)' : ''); label.append(input, text); el('syncDocumentList').append(label);
        }
      }
    }
    el('syncStatus').textContent = manager.status.message;
    el('syncLastTime').textContent = settings.lastSync ? 'Letzter vollständiger Abgleich: ' + new Date(settings.lastSync).toLocaleString('de-DE') : '';
    el('syncPending').textContent = manager.status.pending ? `${manager.status.pending} ${manager.status.pending === 1 ? 'Änderung wartet' : 'Änderungen warten'} auf den Abgleich.` : '';
    const conflicts=Object.entries(settings.entries).filter(([,entry])=>entry.conflict),nextConflictKey=JSON.stringify(conflicts.map(([key,entry])=>[key,entry.conflict]));
    if(conflictKey!==nextConflictKey){conflictKey=nextConflictKey;el('syncConflictList').replaceChildren();
    for (const [key, entry] of conflicts) {
      const row = document.createElement('div'); row.className = 'sync-conflict-row'; const title = document.createElement('strong'); title.textContent = entry.conflict.title || 'Unterschiedliche Fassungen'; const button = document.createElement('button'); button.type = 'button'; button.className = 'ghost-btn'; button.textContent = 'Fassungen vergleichen'; button.dataset.syncConflict = key; button.addEventListener('click', () => onConflict(key, entry)); row.append(title, button); el('syncConflictList').append(row);
    }}
    el('syncConflictSection').hidden = !el('syncConflictList').childElementCount;
  }
  modeChanged('login'); refresh();
  return {refresh};
}

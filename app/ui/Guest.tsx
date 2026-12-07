'use client';
import { useState } from 'react';
import { CloudUpload, Download, LoaderCircle, LogIn, RotateCcw, Share2, ShieldCheck, X } from 'lucide-react';
import { useI18n } from './UIProvider';
import { callNative } from './DeviceSecurity';
import { saveBlob } from '../../lib/report-pdf';
import { localDate } from '../../lib/cash-flow';
import { encryptBackup, decryptBackup, backupFileName, MIN_PASSPHRASE } from '../../lib/guest-backup';
import { guestRecordCount, type GuestStore } from '../../lib/guest';
import { uploadSteps, emptyProfile, type UploadStep } from '../../lib/guest-upload';
import { financeRequest } from '../../lib/api-client';
import type { Profile } from '../../lib/finance';
import type { Records } from '../../lib/record-rules';
// Guest mode screens: what "without an account" means, passphrase-protected backups, and moving the data
// into an account later. Nothing here sends guest data anywhere until the person signs in and asks to upload.
const toDataUrl = (blob: Blob) => new Promise<string>((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(String(r.result)); r.onerror = () => reject(r.error); r.readAsDataURL(blob); });
const canShare = () => typeof (window as any).TWMGAndroid?.shareFile === 'function';

export function GuestPanel({ store, replace, leave, erase }: { store: GuestStore; replace: (next: GuestStore) => boolean; leave: () => void; erase: () => void }) {
    const { tr, confirmAction } = useI18n();
    const [pass, setPass] = useState(''), [again, setAgain] = useState(''), [busy, setBusy] = useState<'' | 'save' | 'share' | 'restore'>(''), [message, setMessage] = useState(''), [error, setError] = useState('');
    const [file, setFile] = useState<File | null>(null), [restorePass, setRestorePass] = useState('');
    const count = guestRecordCount(store);
    async function backup(action: 'save' | 'share') {
        setError(''); setMessage('');
        if (pass.length < MIN_PASSPHRASE) { setError(tr('Use a passphrase of at least {0} characters.', MIN_PASSPHRASE)); return; }
        if (pass !== again) { setError(tr('The two passphrases are different.')); return; }
        setBusy(action);
        try {
            const blob = new Blob([await encryptBackup(store, pass)], { type: 'application/octet-stream' }), name = backupFileName(localDate());
            if (action === 'share' && canShare()) callNative('shareFile', name, await toDataUrl(blob));
            else saveBlob(name, blob);
            setPass(''); setAgain('');
            setMessage(tr('Backup created. Keep the passphrase somewhere safe: without it the backup cannot be opened.'));
        }
        catch (e) { setError(tr((e as Error).message)); }
        setBusy('');
    }
    async function restore() {
        setError(''); setMessage('');
        if (!file) { setError(tr('Choose a backup file first.')); return; }
        if (file.size > 30_000_000) { setError(tr('This file is too large to be a TWMG backup.')); return; }
        setBusy('restore');
        try {
            const next = await decryptBackup(await file.text(), restorePass);
            const n = guestRecordCount(next);
            if (!(await confirmAction(tr('Replace the {0} records on this phone with the {1} records in this backup? This cannot be undone.', count, n), 'Restore'))) { setBusy(''); return; }
            if (!replace({ ...next, updatedAt: Date.now() })) throw Error(tr('Could not save on this device. Please try again.'));
            setFile(null); setRestorePass('');
            setMessage(tr('Backup restored.'));
        }
        catch (e) { setError(tr((e as Error).message)); }
        setBusy('');
    }
    async function remove() {
        if (!(await confirmAction(tr('Remove all {0} records from this phone? Make a backup first if you may need them. This cannot be undone.', count), 'Continue'))) return;
        if (!(await confirmAction(tr('Are you sure? Your guest data will be permanently deleted from this phone.'), 'Delete'))) return;
        erase();
    }
    return <>
        <section className="panel settings-panel guest-panel">
            <h3><ShieldCheck size={18}/>{tr('Using TWMG without an account')}</h3>
            <p>{tr('Your {0} records are stored only on this phone, encrypted with a key that never leaves it. Nothing is sent to a server.', count)}</p>
            <p className="muted">{tr('Uninstalling the app or clearing its storage deletes them. Make regular backups, or sign in to keep them in your account.')}</p>
            <div className="guest-actions">
                <button className="primary" onClick={leave}><LogIn size={16}/>{tr('Sign in or create an account')}</button>
            </div>
            <p className="form-help">{tr('Your guest data stays on this phone. After you sign in, TWMG offers to upload it to your account.')}</p>
        </section>
        <section className="panel settings-panel guest-panel">
            <h3>{tr('Back up')}</h3>
            <p className="muted">{tr('The backup file is encrypted with a passphrase you choose. The passphrase is not saved anywhere, so it cannot be recovered.')}</p>
            <label>{tr('Passphrase')}<input type="password" autoComplete="new-password" minLength={MIN_PASSPHRASE} maxLength={200} value={pass} onChange={e => setPass(e.target.value)}/></label>
            <label>{tr('Repeat passphrase')}<input type="password" autoComplete="new-password" maxLength={200} value={again} onChange={e => setAgain(e.target.value)}/></label>
            <div className="guest-actions">
                {canShare() && <button className="secondary" disabled={!!busy} onClick={() => backup('share')}>{busy === 'share' ? <LoaderCircle size={16} className="spin"/> : <Share2 size={16}/>}{tr('Share backup')}</button>}
                <button className="secondary" disabled={!!busy} onClick={() => backup('save')}>{busy === 'save' ? <LoaderCircle size={16} className="spin"/> : <Download size={16}/>}{tr('Save backup')}</button>
            </div>
        </section>
        <section className="panel settings-panel guest-panel">
            <h3>{tr('Restore')}</h3>
            <label>{tr('Backup file')}<input type="file" onChange={e => setFile(e.target.files?.[0] || null)}/></label>
            <label>{tr('Passphrase')}<input type="password" autoComplete="current-password" maxLength={200} value={restorePass} onChange={e => setRestorePass(e.target.value)}/></label>
            <div className="guest-actions"><button className="secondary" disabled={!!busy} onClick={restore}>{busy === 'restore' ? <LoaderCircle size={16} className="spin"/> : <RotateCcw size={16}/>}{tr('Restore backup')}</button></div>
            {message && <p className="form-help" role="status">{message}</p>}
            {error && <p className="field-error" role="alert">{error}</p>}
        </section>
        <section className="panel settings-panel guest-panel">
            <h3>{tr('Remove from this phone')}</h3>
            <button className="text-button text-danger" onClick={remove}>{tr('Delete guest data')}</button>
        </section>
    </>;
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
const json = { 'Content-Type': 'application/json' };
type Progress = { name: string; done: number; total: number } | null;
// Uploads guest data into the signed-in account, one record at a time through the normal API (every record
// is checked as if typed in online). Safe to stop and run again: what is already there is skipped.
export function GuestUploadDialog({ store, userId, persist, close, finished }: { store: GuestStore; userId: string; persist: (next: GuestStore) => boolean; close: () => void; finished: (removed: boolean) => void }) {
    const { tr, confirmAction } = useI18n();
    const [busy, setBusy] = useState(false), [error, setError] = useState(''), [status, setStatus] = useState(''), [progress, setProgress] = useState<Progress>(null), [done, setDone] = useState(false);
    const count = guestRecordCount(store);
    async function put(step: UploadStep, profile: string) {
        for (;;) {
            try { return await financeRequest('/api/finance', { method: 'PUT', headers: json, body: JSON.stringify({ kind: step.kind, action: 'save', profile, value: step.value }) }); }
            catch (e) {
                // The server limits how fast one account can save; wait and carry on rather than fail.
                if ((e as { status?: number }).status === 429) { setStatus(tr('Pausing for a minute so the server can catch up…')); await sleep(60000); setStatus(''); continue; }
                throw Error(tr('Stopped at “{0}”: {1}', step.label, (e as Error).message));
            }
        }
    }
    async function run() {
        setBusy(true); setError(''); setStatus('');
        try {
            let s = store;
            const uploads: Record<string, string> = { ...(s.uploadedTo === userId ? s.uploads : {}) };
            let profiles: Profile[] = (await financeRequest('/api/finance')).profiles;
            for (const gp of s.profiles) {
                setProgress({ name: gp.name, done: 0, total: 0 });
                let target = uploads[gp.id] && profiles.some(p => p.id === uploads[gp.id]) ? uploads[gp.id] : '';
                // An empty profile in the same currency takes the data; otherwise a new profile is created for it.
                for (const sp of target ? [] : profiles) {
                    if (Object.values(uploads).includes(sp.id) || sp.currency !== gp.currency) continue;
                    const x = await financeRequest('/api/finance?profile=' + encodeURIComponent(sp.id));
                    if (emptyProfile(x.data)) { target = sp.id; break; }
                }
                if (!target) {
                    if (profiles.length >= 3) throw Error(tr('This account already has three profiles with records, so there is no room for “{0}”. Remove or empty a profile, then try again.', gp.name));
                    const created = await financeRequest('/api/finance', { method: 'PUT', headers: json, body: JSON.stringify({ action: 'profile', value: { name: gp.name, country: gp.country, ...(gp.bio ? { bio: gp.bio } : {}), ...(gp.emoji ? { emoji: gp.emoji } : {}), ...(gp.color ? { color: gp.color } : {}), ...(gp.avatar ? { avatar: gp.avatar } : {}) } }) });
                    target = created.id;
                }
                uploads[gp.id] = target; s = { ...s, uploads, uploadedTo: userId };
                if (!persist(s)) throw Error(tr('Could not save on this device. Please try again.'));
                const x = await financeRequest('/api/finance?profile=' + encodeURIComponent(target));
                profiles = x.profiles;
                const sp = profiles.find(p => p.id === target);
                if (sp && sp.currency !== gp.currency) throw Error(tr('“{0}” uses {1} but the account profile uses {2}, so it cannot be uploaded automatically.', gp.name, gp.currency, sp.currency));
                const steps = uploadSteps(s.records[gp.id], x.data as Records);
                for (let i = 0; i < steps.length; i++) { setProgress({ name: gp.name, done: i, total: steps.length }); await put(steps[i], target); }
                setProgress({ name: gp.name, done: steps.length, total: steps.length });
            }
            s = { ...s, uploadedAt: Date.now() };
            persist(s);
            setDone(true);
        }
        catch (e) { setError((e as Error).message); }
        setBusy(false); setStatus('');
    }
    async function removeCopy() {
        if (!(await confirmAction(tr('Remove the guest copy from this phone? Your records are now in your account.'), 'Remove'))) return;
        callNative('guestClear');
        finished(true);
    }
    return <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget && !busy) close(); }}><div className="modal guest-upload" role="dialog" aria-modal="true" aria-labelledby="guest-upload-title">
        <div className="modal-head"><div><span className="eyebrow">{tr('Guest data on this phone')}</span><h2 id="guest-upload-title">{tr(done ? 'Upload complete' : 'Add your guest records to this account?')}</h2></div>{!busy && <button className="icon-button" onClick={close} aria-label={tr('Close')}><X size={20}/></button>}</div>
        {!done && <p>{tr('You recorded {0} items while using TWMG without an account. Upload them to keep them in your account and on your other devices. Each profile goes into an empty profile or a new one, so nothing already in your account is changed.', count)}</p>}
        {done && <p>{tr('All your guest records are now in your account. You can keep the guest copy on this phone or remove it.')}</p>}
        {progress && !done && <p className="muted" role="status">{progress.total ? tr('{0}: {1} of {2}', progress.name, progress.done, progress.total) : tr('Preparing {0}…', progress.name)}</p>}
        {status && <p className="muted" role="status">{status}</p>}
        {error && <p className="field-error" role="alert">{error}</p>}
        <div className="modal-footer">
            {done ? <><button className="secondary" onClick={() => finished(false)}>{tr('Keep for now')}</button><button className="primary" onClick={removeCopy}>{tr('Remove from this phone')}</button></>
                : <><button className="secondary" disabled={busy} onClick={close}>{tr('Not now')}</button><button className="primary" disabled={busy} onClick={run}>{busy ? <LoaderCircle size={16} className="spin"/> : <CloudUpload size={16}/>}{tr(error ? 'Try again' : 'Upload')}</button></>}
        </div>
    </div></div>;
}

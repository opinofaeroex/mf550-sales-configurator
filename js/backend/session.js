import { BACKEND } from '../config/backend.js';
import { client, configured } from './client.js';

/**
 * Employee session. Google sign-in (Workspace, @aeroex.com suggested to Google with `hd`); the DATABASE decides who is
 * an employee (public.is_employee(): Google + exactly @aeroex.com). This class only mirrors that answer for the UI:
 * a signed-in account the database does not accept is signed out again with a message.
 */
export class Session {
  constructor() {
    this.state = { configured, status: configured ? 'loading' : 'off', email: null, name: null, userId: null, employee: false, message: '' };
    this.listeners = new Set();
  }
  subscribe(fn) { this.listeners.add(fn); fn(this.state); return () => this.listeners.delete(fn); }
  set(patch) { this.state = { ...this.state, ...patch }; for (const fn of this.listeners) fn(this.state); }

  async init() {
    const sb = await client(); if (!sb) return;
    this.sb = sb;
    const back = sessionStorage.getItem('mf550.returnHash');                 // the configuration before the Google round trip
    if (back && !location.hash) { history.replaceState(null, '', back); window.dispatchEvent(new HashChangeEvent('hashchange')); }
    sessionStorage.removeItem('mf550.returnHash');
    const { data } = await sb.auth.getSession();
    await this.update(data.session);
    sb.auth.onAuthStateChange((_event, s) => { setTimeout(() => this.update(s), 0); });
  }

  async update(session) {
    if (!session) { this.set({ status: 'signed-out', email: null, name: null, userId: null, employee: false }); return; }
    const email = session.user && session.user.email, name = (session.user && session.user.user_metadata && session.user.user_metadata.full_name) || email;
    this.set({ status: 'checking', email, name, userId: session.user && session.user.id });
    const { data, error } = await this.sb.rpc('is_employee');
    if (error) { this.set({ status: 'error', employee: false, message: 'Could not check your account with the AEROEX server.' }); return; }
    if (data !== true) {
      await this.sb.auth.signOut();
      this.set({ status: 'signed-out', email: null, name: null, userId: null, employee: false, message: `${email} is not an AEROEX Google account (@${BACKEND.employeeDomain}).` });
      return;
    }
    this.set({ status: 'employee', employee: true, message: '' });
  }

  async signIn() {
    if (!this.sb) return;
    sessionStorage.setItem('mf550.returnHash', location.hash || '');
    const { error } = await this.sb.auth.signInWithOAuth({ provider: 'google', options: {
      redirectTo: location.origin + location.pathname, queryParams: { hd: BACKEND.employeeDomain, prompt: 'select_account' } } });
    if (error) this.set({ message: error.message });
  }

  async signOut() { if (this.sb) await this.sb.auth.signOut(); this.set({ status: 'signed-out', email: null, name: null, userId: null, employee: false }); }
}

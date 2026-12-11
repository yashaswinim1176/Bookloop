import { initializeApp, getApps } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = getApps().length ? getApps()[0] : initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const firestore = getFirestore(app);
export const googleAuthProvider = new GoogleAuthProvider();
googleAuthProvider.setCustomParameters({ prompt: 'select_account' });

// Dedicated provider with Gmail send scope requested only when user sends reading summary via Gmail
export const gmailAuthProvider = new GoogleAuthProvider();
gmailAuthProvider.addScope('https://www.googleapis.com/auth/gmail.send');
gmailAuthProvider.setCustomParameters({ prompt: 'select_account' });

// Store Google Workspace OAuth access token strictly in memory (never in localStorage/sessionStorage)
let inMemoryGmailAccessToken: string | null = null;

export function setGmailAccessToken(token: string | null) {
  inMemoryGmailAccessToken = token;
}

export function getGmailAccessToken(): string | null {
  return inMemoryGmailAccessToken;
}

export function clearGmailAccessToken() {
  inMemoryGmailAccessToken = null;
}

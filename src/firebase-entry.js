// Point d'entrée Firebase (regroupé par esbuild dans renderer/firebase-bundle.js)
import { initializeApp, deleteApp } from 'firebase/app';
import {
  getAuth, signInWithEmailAndPassword, createUserWithEmailAndPassword, signOut,
  onAuthStateChanged, updatePassword, signInAnonymously, setPersistence, browserLocalPersistence
} from 'firebase/auth';
import {
  getDatabase, ref, get, set, update, remove, push, onValue, onChildAdded, onChildChanged,
  onChildRemoved, off, serverTimestamp, runTransaction, onDisconnect, query, orderByChild,
  limitToLast, child
} from 'firebase/database';

window.FB = {
  initializeApp, deleteApp,
  getAuth, signInWithEmailAndPassword, createUserWithEmailAndPassword, signOut, onAuthStateChanged,
  updatePassword, signInAnonymously, setPersistence, browserLocalPersistence,
  getDatabase, ref, get, set, update, remove, push, onValue, onChildAdded, onChildChanged, onChildRemoved,
  off, serverTimestamp, runTransaction, onDisconnect, query, orderByChild, limitToLast, child
};

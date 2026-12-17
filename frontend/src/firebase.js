import { initializeApp } from "firebase/app";
import { getAuth } from "firebase/auth";

const firebaseConfig = {
  apiKey: "AIzaSyAVs0hMLgXQjoF5gQS8gZFgQULkRkpXRYQ",
  authDomain: "nova-ai-b2bee.firebaseapp.com",
  projectId: "nova-ai-b2bee",
  storageBucket: "nova-ai-b2bee.firebasestorage.app",
  messagingSenderId: "234171579516",
  appId: "1:234171579516:web:3712f8b26ba98de3ee1df9"
};

const app = initializeApp(firebaseConfig);

export const auth = getAuth(app);
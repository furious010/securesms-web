// Import the functions you need from the SDKs you need
import { initializeApp } from "firebase/app";
import { getAnalytics } from "firebase/analytics";
// TODO: Add SDKs for Firebase products that you want to use
// https://firebase.google.com/docs/web/setup#available-libraries

// Your web app's Firebase configuration
// For Firebase JS SDK v7.20.0 and later, measurementId is optional
const firebaseConfig = {
  apiKey: "AIzaSyAauZXuJ8G4ZX1191Iekl6j5mE15IGX_zU",
  authDomain: "first-70ccc.firebaseapp.com",
  projectId: "first-70ccc",
  storageBucket: "first-70ccc.firebasestorage.app",
  messagingSenderId: "915440395718",
  appId: "1:915440395718:web:473975a87aab7aa12cbec7",
  measurementId: "G-7HMYZ8R945"
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);
const analytics = getAnalytics(app);

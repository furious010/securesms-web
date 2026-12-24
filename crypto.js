// Yahi exact algorithm, iterations aur key-length Android app ke CryptoHelper.kt
// mein bhi hai. Password browser se kabhi server par nahi jaata -- sirf isi
// function ke andar key banane ke liye use hota hai.

const CryptoHelperWeb = (() => {
  const ITERATIONS = 100000;
  const KEY_LENGTH_BITS = 256;

  function b64ToBytes(b64) {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }

  function bytesToB64(bytes) {
    let bin = "";
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  }

  async function deriveKey(password, saltB64) {
    const salt = b64ToBytes(saltB64);
    const enc = new TextEncoder();
    const baseKey = await crypto.subtle.importKey(
      "raw", enc.encode(password), "PBKDF2", false, ["deriveKey"]
    );
    return crypto.subtle.deriveKey(
      { name: "PBKDF2", salt, iterations: ITERATIONS, hash: "SHA-256" },
      baseKey,
      { name: "AES-GCM", length: KEY_LENGTH_BITS },
      false,
      ["encrypt", "decrypt"]
    );
  }

  // Phone ko command (jaise "ye SMS bhejo") bhejne ke liye bhi same tarah encrypt karte hain,
  // taaki server ko bhi pata na chale aap kisko kya bhej rahe hain.
  async function encrypt(plainText, key) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const enc = new TextEncoder();
    const cipherBuf = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, enc.encode(plainText));
    return `${bytesToB64(iv)}:${bytesToB64(new Uint8Array(cipherBuf))}`;
  }

  // input format: "ivBase64:cipherBase64" (same format Android bhejta hai)
  async function decrypt(packed, key) {
    const [ivB64, cipherB64] = packed.split(":");
    const iv = b64ToBytes(ivB64);
    const cipherBytes = b64ToBytes(cipherB64);
    const plainBuf = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, cipherBytes);
    return new TextDecoder().decode(plainBuf);
  }

  return { deriveKey, decrypt, encrypt };
})();

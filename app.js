firebase.initializeApp(FIREBASE_CONFIG);
const auth = firebase.auth();
const db = firebase.firestore();

let decryptionKey = null;
let currentUid = null;
let allMessages = []; // { id, sender, body, timestamp, deviceId }
let deviceMap = {}; // { deviceId: decryptedName }
let unsubscribe = null;
let devicesUnsubscribe = null;

const loginScreen = document.getElementById("loginScreen");
const dashboardScreen = document.getElementById("dashboardScreen");
const loginButton = document.getElementById("loginButton");
const logoutButton = document.getElementById("logoutButton");
const loginError = document.getElementById("loginError");
const feed = document.getElementById("messageFeed");
const searchField = document.getElementById("searchField");
const deviceFilter = document.getElementById("deviceFilter");
const statusDot = document.getElementById("statusDot");
const statusText = document.getElementById("statusText");
const phonesButton = document.getElementById("phonesButton");
const phonesModal = document.getElementById("phonesModal");
const phonesList = document.getElementById("phonesList");
const phonesClose = document.getElementById("phonesClose");
const composeDevice = document.getElementById("composeDevice");

phonesButton.addEventListener("click", () => {
  renderPhonesList();
  phonesModal.classList.remove("hidden");
});
phonesClose.addEventListener("click", () => phonesModal.classList.add("hidden"));

loginButton.addEventListener("click", handleLogin);
document.getElementById("passwordField").addEventListener("keydown", e => {
  if (e.key === "Enter") handleLogin();
});

async function handleLogin() {
  const email = document.getElementById("emailField").value.trim();
  const password = document.getElementById("passwordField").value;
  loginError.textContent = "";

  if (!email || !password) {
    loginError.textContent = "Email aur password dono bharein.";
    return;
  }

  loginButton.disabled = true;
  loginButton.textContent = "Checking…";

  try {
    const cred = await auth.signInWithEmailAndPassword(email, password);
    const uid = cred.user.uid;

    const userDoc = await db.collection("users").doc(uid).get();
    if (!userDoc.exists || !userDoc.data().salt) {
      loginError.textContent = "Account mila, par abhi tak phone se setup complete nahi hua.";
      await auth.signOut();
      return;
    }

    decryptionKey = await CryptoHelperWeb.deriveKey(password, userDoc.data().salt);
    showDashboard(uid);
  } catch (err) {
    loginError.textContent = "Login fail: galat email/password ya account nahi bana.";
  } finally {
    loginButton.disabled = false;
    loginButton.textContent = "Dekhein";
  }
}

logoutButton.addEventListener("click", () => {
  if (unsubscribe) unsubscribe();
  if (devicesUnsubscribe) devicesUnsubscribe();
  auth.signOut();
  decryptionKey = null;
  allMessages = [];
  deviceMap = {};
  dashboardScreen.classList.add("hidden");
  loginScreen.classList.remove("hidden");
});

function showDashboard(uid) {
  currentUid = uid;
  loginScreen.classList.add("hidden");
  dashboardScreen.classList.remove("hidden");
  setStatus("connecting");

  unsubscribe = db.collection("users").doc(uid).collection("messages")
    .orderBy("timestamp", "desc")
    .onSnapshot(
      async snapshot => {
        setStatus("live");
        const decrypted = [];
        for (const docSnap of snapshot.docs) {
          const data = docSnap.data();
          try {
            const sender = await CryptoHelperWeb.decrypt(data.sender, decryptionKey);
            const body = await CryptoHelperWeb.decrypt(data.body, decryptionKey);
            decrypted.push({
              id: docSnap.id,
              sender,
              body,
              timestamp: data.timestamp,
              deviceId: data.deviceId || null
            });
          } catch (e) {
            // Galat password se derive hui key ke saath decrypt fail hoga
          }
        }
        allMessages = decrypted;
        renderFeed(searchField.value);
      },
      () => setStatus("down")
    );

  devicesUnsubscribe = db.collection("users").doc(uid).collection("devices")
    .onSnapshot(async snapshot => {
      const map = {};
      for (const docSnap of snapshot.docs) {
        const data = docSnap.data();
        try {
          map[docSnap.id] = data.name ? await CryptoHelperWeb.decrypt(data.name, decryptionKey) : "Naya phone";
        } catch (e) {
          map[docSnap.id] = "Naya phone";
        }
      }
      deviceMap = map;
      populateDeviceDropdowns();
      renderFeed(searchField.value);
    });
}

function populateDeviceDropdowns() {
  const entries = Object.entries(deviceMap);

  const prevFilter = deviceFilter.value;
  deviceFilter.innerHTML = `<option value="all">Sabhi phones</option>`;
  entries.forEach(([id, name]) => {
    deviceFilter.innerHTML += `<option value="${id}">${escapeHtml(name)}</option>`;
  });
  if ([...deviceFilter.options].some(o => o.value === prevFilter)) deviceFilter.value = prevFilter;

  composeDevice.innerHTML = entries.length
    ? entries.map(([id, name]) => `<option value="${id}">${escapeHtml(name)}</option>`).join("")
    : `<option value="">Koi phone register nahi hua abhi tak</option>`;

  renderPhonesList();
}

function renderPhonesList() {
  const entries = Object.entries(deviceMap);
  phonesList.innerHTML = entries.length
    ? entries.map(([id, name]) => `
        <div class="phone-row">
          <input type="text" value="${escapeHtml(name)}" data-id="${id}" />
          <button data-id="${id}">Save</button>
        </div>`).join("")
    : `<p class="empty" style="margin-top:0">Abhi koi phone register nahi hua. App kholkar permission allow karein.</p>`;

  phonesList.querySelectorAll("button[data-id]").forEach(btn => {
    btn.addEventListener("click", async () => {
      const id = btn.dataset.id;
      const input = phonesList.querySelector(`input[data-id="${id}"]`);
      const newName = input.value.trim();
      if (!newName || !currentUid) return;
      const encryptedName = await CryptoHelperWeb.encrypt(newName, decryptionKey);
      await db.collection("users").doc(currentUid).collection("devices").doc(id)
        .set({ name: encryptedName }, { merge: true });
    });
  });
}

/** Sirf dashboard-copy se hata deta hai. Phone ki asli SMS inbox ko ye kabhi touch nahi karta. */
async function deleteMessage(id) {
  if (!currentUid) return;
  if (!confirm("Ye sirf dashboard se hatega, phone ki asli inbox se nahi. Hatayein?")) return;
  await db.collection("users").doc(currentUid).collection("messages").doc(id).delete();
}

function setStatus(state) {
  statusDot.className = "dot " + (state === "live" ? "live" : state === "down" ? "down" : "");
  statusText.textContent = state === "live" ? "Live — encrypted" : state === "down" ? "Disconnected" : "Connecting…";
}

searchField.addEventListener("input", () => renderFeed(searchField.value));
deviceFilter.addEventListener("change", () => renderFeed(searchField.value));

function renderFeed(query) {
  const q = (query || "").toLowerCase().trim();
  const selectedDevice = deviceFilter.value;

  let filtered = allMessages;
  if (selectedDevice !== "all") {
    filtered = filtered.filter(m => m.deviceId === selectedDevice);
  }
  if (q) {
    filtered = filtered.filter(m => m.sender.toLowerCase().includes(q) || m.body.toLowerCase().includes(q));
  }

  if (filtered.length === 0) {
    feed.innerHTML = `<p class="empty">Koi message nahi mila.</p>`;
    return;
  }

  let html = "";
  let lastDay = "";
  for (const m of filtered) {
    const date = new Date(m.timestamp);
    const dayLabel = date.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
    if (dayLabel !== lastDay) {
      html += `<div class="day-divider">${dayLabel}</div>`;
      lastDay = dayLabel;
    }
    const timeLabel = date.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });
    const deviceName = m.deviceId ? (deviceMap[m.deviceId] || "Phone") : null;
    html += `
      <div class="msg">
        <div class="row">
          <span>
            ${deviceName ? `<span class="device-tag">${escapeHtml(deviceName)}</span>` : ""}<span class="sender">${escapeHtml(m.sender)}</span>
          </span>
          <span>
            <span class="time">${timeLabel}</span>
            <button class="deleteBtn" data-id="${m.id}" title="Dashboard se hatayein">✕</button>
          </span>
        </div>
        <div class="body">${escapeHtml(m.body)}</div>
      </div>`;
  }
  feed.innerHTML = html;

  feed.querySelectorAll(".deleteBtn").forEach(btn => {
    btn.addEventListener("click", () => deleteMessage(btn.dataset.id));
  });
}

function escapeHtml(str) {
  const div = document.createElement("div");
  div.textContent = str;
  return div.innerHTML;
}

// ---------- Compose / send SMS ----------
const composeModal = document.getElementById("composeModal");
const composeButton = document.getElementById("composeButton");
const composeCancel = document.getElementById("composeCancel");
const composeSend = document.getElementById("composeSend");
const composeTo = document.getElementById("composeTo");
const composeBody = document.getElementById("composeBody");
const composeStatus = document.getElementById("composeStatus");

composeButton.addEventListener("click", () => {
  composeTo.value = "";
  composeBody.value = "";
  composeStatus.textContent = "";
  composeModal.classList.remove("hidden");
});

composeCancel.addEventListener("click", () => composeModal.classList.add("hidden"));

composeSend.addEventListener("click", async () => {
  const to = composeTo.value.trim();
  const body = composeBody.value.trim();
  const deviceId = composeDevice.value;

  if (!to || !body) {
    composeStatus.textContent = "Number aur message dono bharein.";
    return;
  }
  if (!deviceId) {
    composeStatus.textContent = "Koi phone registered nahi hai abhi — pehle phone mein app khol kar permission allow karein.";
    return;
  }
  if (!currentUid || !decryptionKey) return;

  composeSend.disabled = true;
  composeStatus.textContent = `${escapeHtml(deviceMap[deviceId] || "Phone")} ko bheja ja raha hai…`;

  try {
    const encryptedTo = await CryptoHelperWeb.encrypt(to, decryptionKey);
    const encryptedBody = await CryptoHelperWeb.encrypt(body, decryptionKey);

    const commandRef = await db
      .collection("users").doc(currentUid)
      .collection("commands")
      .add({
        type: "send_sms",
        deviceId,
        to: encryptedTo,
        body: encryptedBody,
        status: "pending",
        createdAt: firebase.firestore.FieldValue.serverTimestamp()
      });

    // Phone jab command process karega, status yahan badlega -- usey live sunte hain.
    const stopWatching = commandRef.onSnapshot(snap => {
      const status = snap.data()?.status;
      if (status === "sent") {
        composeStatus.textContent = "✓ Bhej diya gaya.";
        stopWatching();
        setTimeout(() => composeModal.classList.add("hidden"), 900);
      } else if (status === "failed") {
        composeStatus.textContent = "✕ Bhejne mein error aaya. Phone online hai check karein.";
        stopWatching();
      }
    });

    // 20 second mein phone ne jawab na diya to user ko bata do (phone shayad offline/band hai)
    setTimeout(() => {
      if (composeStatus.textContent.includes("bheja ja raha")) {
        composeStatus.textContent = "Phone abhi online nahi lag raha — command queue mein hai, phone online hote hi bhejega.";
      }
    }, 20000);
  } catch (e) {
    composeStatus.textContent = "Error: " + e.message;
  } finally {
    composeSend.disabled = false;
  }
});

// Agar session pehle se login hai (browser refresh), seedha dashboard dikhao
auth.onAuthStateChanged(user => {
  if (user && decryptionKey) {
    showDashboard(user.uid);
  }
});

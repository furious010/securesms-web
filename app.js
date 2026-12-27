firebase.initializeApp(FIREBASE_CONFIG);
const auth = firebase.auth();
const db = firebase.firestore();

let decryptionKey = null;
let currentUid = null;
let allMessages = [];
let deviceMap = {};
let unsubscribe = null;
let devicesUnsubscribe = null;
let openSender = null;

const loginScreen = document.getElementById("loginScreen");
const dashboardScreen = document.getElementById("dashboardScreen");
const loginButton = document.getElementById("loginButton");
const logoutButton = document.getElementById("logoutButton");
const loginError = document.getElementById("loginError");
const searchField = document.getElementById("searchField");
const deviceFilter = document.getElementById("deviceFilter");
const statusDot = document.getElementById("statusDot");
const statusText = document.getElementById("statusText");
const phonesButton = document.getElementById("phonesButton");
const phonesModal = document.getElementById("phonesModal");
const phonesList = document.getElementById("phonesList");
const phonesClose = document.getElementById("phonesClose");
const composeDevice = document.getElementById("composeDevice");
const conversationList = document.getElementById("conversationList");
const threadView = document.getElementById("threadView");
const appBody = document.querySelector(".appBody");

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
  openSender = null;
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
            decrypted.push({ id: docSnap.id, sender, body, timestamp: data.timestamp, deviceId: data.deviceId || null });
          } catch (e) {}
        }
        allMessages = decrypted;
        renderAll();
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
      renderAll();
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
    : `<p class="empty" style="margin-top:0">Abhi koi phone register nahi hua.</p>`;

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

async function deleteMessage(id) {
  if (!currentUid) return;
  if (!confirm("Ye sirf dashboard se hatega, phone ki asli inbox se nahi. Hatayein?")) return;
  await db.collection("users").doc(currentUid).collection("messages").doc(id).delete();
}

searchField.addEventListener("input", renderAll);
deviceFilter.addEventListener("change", renderAll);

function setStatus(state) {
  statusDot.className = "dot " + (state === "live" ? "live" : state === "down" ? "down" : "");
  statusText.textContent = state === "live" ? "Live — encrypted" : state === "down" ? "Disconnected" : "Connecting…";
}

function getFilteredMessages() {
  const q = (searchField.value || "").toLowerCase().trim();
  const selectedDevice = deviceFilter.value;
  let filtered = allMessages;
  if (selectedDevice !== "all") filtered = filtered.filter(m => m.deviceId === selectedDevice);
  if (q) filtered = filtered.filter(m => m.sender.toLowerCase().includes(q) || m.body.toLowerCase().includes(q));
  return filtered;
}

function groupBySender(messages) {
  const groups = {};
  for (const m of messages) {
    if (!groups[m.sender]) groups[m.sender] = [];
    groups[m.sender].push(m);
  }
  return Object.entries(groups)
    .map(([sender, msgs]) => ({
      sender,
      msgs: msgs.sort((a, b) => a.timestamp - b.timestamp),
      last: msgs.reduce((a, b) => (a.timestamp > b.timestamp ? a : b))
    }))
    .sort((a, b) => b.last.timestamp - a.last.timestamp);
}

function renderAll() {
  const filtered = getFilteredMessages();
  const groups = groupBySender(filtered);
  renderConversationList(groups);
  renderThread(groups);
}

function renderConversationList(groups) {
  if (groups.length === 0) {
    conversationList.innerHTML = `<p class="empty">Koi message nahi mila.</p>`;
    return;
  }
  conversationList.innerHTML = groups.map(g => {
    const date = new Date(g.last.timestamp);
    const timeLabel = date.toLocaleDateString("en-IN", { day: "numeric", month: "short" });
    const initial = (g.sender || "?").replace(/[^A-Za-z0-9]/g, "")[0]?.toUpperCase() || "#";
    const deviceName = g.last.deviceId ? deviceMap[g.last.deviceId] : null;
    return `
      <div class="convo-row ${g.sender === openSender ? "active" : ""}" data-sender="${escapeHtml(g.sender)}">
        <div class="convo-avatar">${escapeHtml(initial)}</div>
        <div class="convo-text">
          <div class="convo-top">
            <span class="convo-sender">${escapeHtml(g.sender)}</span>
            <span class="convo-time">${timeLabel}</span>
          </div>
          <div class="convo-preview">${escapeHtml(g.last.body)}</div>
          ${deviceName ? `<span class="convo-device">${escapeHtml(deviceName)}</span>` : ""}
        </div>
      </div>`;
  }).join("");

  conversationList.querySelectorAll(".convo-row").forEach(row => {
    row.addEventListener("click", () => {
      openSender = row.dataset.sender;
      appBody.classList.add("threadOpen");
      renderAll();
    });
  });
}

function renderThread(groups) {
  const group = groups.find(g => g.sender === openSender);
  if (!group) {
    threadView.innerHTML = `<p class="empty">Koi bhi conversation select karein dekhne ke liye.</p>`;
    return;
  }

  let html = `
    <div class="threadHeader">
      <div><button class="backBtn" id="backToList">‹ Wapas</button><span class="name">${escapeHtml(group.sender)}</span></div>
    </div>
    <div class="threadMessages">`;

  let lastDay = "";
  for (const m of group.msgs) {
    const date = new Date(m.timestamp);
    const dayLabel = date.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
    if (dayLabel !== lastDay) {
      html += `<div class="day-divider">${dayLabel}</div>`;
      lastDay = dayLabel;
    }
    const timeLabel = date.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });
    html += `
      <div class="msg">
        <div class="row">
          <span class="time">${timeLabel}</span>
          <button class="deleteBtn" data-id="${m.id}">✕</button>
        </div>
        <div class="body">${escapeHtml(m.body)}</div>
      </div>`;
  }
  html += `</div>`;
  threadView.innerHTML = html;

  threadView.querySelectorAll(".deleteBtn").forEach(btn => {
    btn.addEventListener("click", () => deleteMessage(btn.dataset.id));
  });

  const backBtn = document.getElementById("backToList");
  if (backBtn) backBtn.addEventListener("click", () => {
    appBody.classList.remove("threadOpen");
  });

  threadView.querySelector(".threadMessages").scrollTop = 999999;
}

function escapeHtml(str) {
  const div = document.createElement("div");
  div.textContent = str;
  return div.innerHTML;
}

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

  if (!to || !body) { composeStatus.textContent = "Number aur message dono bharein."; return; }
  if (!deviceId) { composeStatus.textContent = "Koi phone registered nahi hai abhi."; return; }
  if (!currentUid || !decryptionKey) return;

  composeSend.disabled = true;
  composeStatus.textContent = "Bheja ja raha hai…";

  try {
    const encryptedTo = await CryptoHelperWeb.encrypt(to, decryptionKey);
    const encryptedBody = await CryptoHelperWeb.encrypt(body, decryptionKey);

    const commandRef = await db.collection("users").doc(currentUid).collection("commands").add({
      type: "send_sms",
      deviceId,
      to: encryptedTo,
      body: encryptedBody,
      status: "pending",
      createdAt: firebase.firestore.FieldValue.serverTimestamp()
    });

    const stopWatching = commandRef.onSnapshot(snap => {
      const status = snap.data()?.status;
      if (status === "sent") {
        composeStatus.textContent = "✓ Bhej diya gaya.";
        stopWatching();
        setTimeout(() => composeModal.classList.add("hidden"), 900);
      } else if (status === "failed") {
        composeStatus.textContent = "✕ Error aaya.";
        stopWatching();
      }
    });
  } catch (e) {
    composeStatus.textContent = "Error: " + e.message;
  } fin

"use client";
import React, { useCallback, useMemo, useState, useEffect, useRef } from "react";

// Render message text with clickable links.
// Supports Markdown links [text](https://...) and bare URLs.
function renderMessageWithLinks(text, opts = {}) {
  const isTyping = !!opts.isTyping;
  const safeText = String(text ?? "");
  const lines = safeText.split(/\n/);
  const mdLink = /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g;
  const bareUrl = /(https?:\/\/[^\s]+)/g;

  return lines.map((line, li) => {
    let displayLine = line;
    if (isTyping) {
      const partialMd = /\[([^\]]+)\]\([^)]*$/;
      while (partialMd.test(displayLine)) {
        displayLine = displayLine.replace(partialMd, "$1");
      }
    }

    const pattern = new RegExp(`${mdLink.source}|${bareUrl.source}`, "g");
    const parts = [];
    let lastIndex = 0;
    let match;

    while ((match = pattern.exec(displayLine)) !== null) {
      if (match.index > lastIndex) {
        parts.push(displayLine.slice(lastIndex, match.index));
      }
      let href, label;
      if (match[1] && match[2]) {
        label = match[1];
        href = match[2];
      } else {
        label = match[0];
        href = match[0];
      }
      if (match[1] && match[2]) {
        parts.push(
          <React.Fragment key={`msg-link-${li}-${parts.length}`}>
            {label}
          </React.Fragment>
        );
      }
      lastIndex = pattern.lastIndex;
    }

    if (lastIndex < displayLine.length) {
      parts.push(displayLine.slice(lastIndex));
    }

    return (
      <React.Fragment key={`msg-line-${li}`}>
        {parts}
        {li < lines.length - 1 ? <br /> : null}
      </React.Fragment>
    );
  });
}

function sanitizeTypingDisplay(text) {
  const safe = String(text ?? "");
  const mdComplete = /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g;
  const bareUrl = /(https?:\/\/[^\s]+)/g;
  const mdPartial = /\[([^\]]+)\]\([^)]*$/;

  const lines = safe.split(/\n/);
  const out = lines.map((line) => {
    let s = line;
    s = s.replace(mdComplete, "$1");
    s = s.replace(bareUrl, "");
    let guard = 0;
    while (mdPartial.test(s) && guard++ < 10) {
      s = s.replace(mdPartial, "$1");
    }
    return s;
  });
  return out.join("\n");
}

const defaultConfig = {
  webhook: { url: "", route: "" },
  typingSpeedMs: 20,
  branding: {
    logo: "",
    name: "",
    welcomeText: "",
    responseTimeText: "",
    poweredBy: {
      text: "Powered by BNI Delta",
      link: "https://bnidelta.com/",
    },
  },
  style: {
    primaryColor: "#CF2030",
    secondaryColor: "#2D2D2D",
    position: "right",
    backgroundColor: "#FFFFFF",
    fontColor: "#4A4A4A",
  },
  audio: {
    sendVolume: 0.2,
    receiveVolume: 0.1,
  },
};

export default function Chatbot({ config: userConfig }) {
  const normalizeInput = useCallback((text) => {
    const raw = String(text ?? "");
    const collapsed = raw.replace(/\s+/g, " ").trim();
    return collapsed.replace(/[.!?…]+$/g, "");
  }, []);

  const config = useMemo(() => {
    const merged = {
      webhook: { ...defaultConfig.webhook, ...(userConfig?.webhook || {}) },
      branding: {
        ...defaultConfig.branding,
        ...(userConfig?.branding || {}),
        poweredBy: {
          ...defaultConfig.branding.poweredBy,
          ...(userConfig?.branding?.poweredBy || {}),
        },
      },
      style: { ...defaultConfig.style, ...(userConfig?.style || {}) },
      audio: { ...defaultConfig.audio, ...(userConfig?.audio || {}) },
      typingSpeedMs: Number(
        userConfig?.typingSpeedMs ?? defaultConfig.typingSpeedMs
      ),
    };
    return merged;
  }, [userConfig]);

  const [open, setOpen] = useState(false);
  const [started, setStarted] = useState(false);
  const [sessionId, setSessionId] = useState("");
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState([]);
  const [sending, setSending] = useState(false);
  const [hasFocus, setHasFocus] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [isMobile, setIsMobile] = useState(false);
  const [visitFormOpen, setVisitFormOpen] = useState(false);
  const [visitSending, setVisitSending] = useState(false);
  const [visitError, setVisitError] = useState("");
  const [visitErrors, setVisitErrors] = useState({});
  const [visitTouched, setVisitTouched] = useState({
    fullName: false,
    email: false,
    phone: false,
    company: false,
    profession: false,
    message: false,
  });
  const [visitSubmitAttempted, setVisitSubmitAttempted] = useState(false);
  const [visitForm, setVisitForm] = useState({
    fullName: "",
    email: "",
    phone: "",
    company: "",
    profession: "",
    message: "",
  });

  const typingSpeedMs = Math.max(1, Number(config?.typingSpeedMs ?? 20));
  const positionLeft = config.style.position === "left";
  const legacyVolume = Number(config?.audio?.volume);
  const sendVolumeRaw =
    Number.isFinite(legacyVolume) ? legacyVolume : Number(config?.audio?.sendVolume);
  const receiveVolumeRaw =
    Number.isFinite(legacyVolume) ? legacyVolume : Number(config?.audio?.receiveVolume);
  const sendVolume = Math.min(1, Math.max(0, Number.isFinite(sendVolumeRaw) ? sendVolumeRaw : 0.4));
  const receiveVolume = Math.min(
    1,
    Math.max(0, Number.isFinite(receiveVolumeRaw) ? receiveVolumeRaw : 0.4)
  );

  const scrollToBottom = useCallback(
    (force = false) => {
      const container = messagesRef.current;
      if (!container) return;
      const distance =
        container.scrollHeight - (container.scrollTop + container.clientHeight);
      if (force || distance <= 80) {
        container.scrollTop = container.scrollHeight;
      }
    },
    []
  );

  const containerRef = useRef(null);
  const toggleRef = useRef(null);
  const messagesRef = useRef(null);
  const lastBotRef = useRef(null);
  const typingTimerRef = useRef(null);
  const typingMessageIdRef = useRef(null);
  const typingFullTextRef = useRef("");
  const sendAudioRef = useRef(null);
  const receiveAudioRef = useRef(null);
  const lastSoundAtRef = useRef(0);
  const audioUnlockedRef = useRef(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const send = new Audio("/send.mp3");
    const receive = new Audio("/recieve.mp3");
    send.preload = "auto";
    receive.preload = "auto";
    send.volume = sendVolume;
    receive.volume = receiveVolume;
    sendAudioRef.current = send;
    receiveAudioRef.current = receive;
  }, [sendVolume, receiveVolume]);

  const unlockAudio = useCallback(() => {
    if (audioUnlockedRef.current) return;
    const audios = [sendAudioRef.current, receiveAudioRef.current].filter(Boolean);
    if (!audios.length) return;
    audioUnlockedRef.current = true;
    audios.forEach((audio) => {
      try {
        audio.muted = true;
        const res = audio.play();
        if (res && typeof res.catch === "function") {
          res.catch(() => {});
        }
        audio.pause();
        audio.currentTime = 0;
        audio.muted = false;
      } catch {
        // ignore unlock failures
      }
    });
  }, []);

  const playSound = useCallback((type) => {
    if (typeof window === "undefined") return;
    const nowMs = Date.now();
    if (nowMs - lastSoundAtRef.current < 120) return;
    lastSoundAtRef.current = nowMs;

    const audio = type === "send" ? sendAudioRef.current : receiveAudioRef.current;
    if (!audio) return;
    try {
      audio.currentTime = 0;
      const res = audio.play();
      if (res && typeof res.catch === "function") {
        res.catch(() => {});
      }
    } catch {
      // ignore playback failures
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    const onDocMouseDown = (e) => {
      const withinContainer = containerRef.current?.contains(e.target);
      const withinToggle = toggleRef.current?.contains(e.target);
      if (!withinContainer && !withinToggle) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocMouseDown);
    return () => document.removeEventListener("mousedown", onDocMouseDown);
  }, [open]);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!mounted) return;
    const mql = window.matchMedia("(max-width: 640px)");
    const update = () => setIsMobile(mql.matches);
    update();
    mql.addEventListener("change", update);
    window.addEventListener("resize", update);
    return () => {
      mql.removeEventListener("change", update);
      window.removeEventListener("resize", update);
    };
  }, [mounted]);

  useEffect(() => {
    return () => {
      if (typingTimerRef.current) {
        clearInterval(typingTimerRef.current);
        typingTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!messages.length) return;
    const container = messagesRef.current;
    if (!container) return;
    const last = messages[messages.length - 1];
    if (last.role === "user") {
      scrollToBottom(true);
    } else {
      const isTypingCurrent =
        Boolean(typingTimerRef.current) && last.id === typingMessageIdRef.current;
      if (isTypingCurrent) {
        scrollToBottom(false);
      } else if (lastBotRef.current) {
        lastBotRef.current.scrollIntoView({ block: "nearest", behavior: "smooth" });
      } else {
        scrollToBottom(true);
      }
    }
  }, [messages, scrollToBottom]);

  useEffect(() => {
    if (!sending) return;
    scrollToBottom(true);
  }, [sending, scrollToBottom]);

  useEffect(() => {
    if (hasFocus && input && !sending) {
      scrollToBottom(true);
    }
  }, [hasFocus, input, sending, scrollToBottom]);

  const addMessage = useCallback((role, text) => {
    const id = crypto.randomUUID();
    setMessages((prev) => [...prev, { id, role, text }]);
  }, []);

  const extractLinks = useCallback((fullText) => {
    const s = String(fullText || "");
    const stripTrailingPunct = (u) => (u || "").trim().replace(/[\)\]\}\>\.,!?:;]+$/g, "");

    const normalizeKey = (rawUrl) => {
      try {
        const cleaned = stripTrailingPunct(rawUrl);
        const u = new URL(cleaned);
        const host = (u.hostname || "").toLowerCase().replace(/^www\./, "");
        const sp = new URLSearchParams(u.search);
        const kept = new URLSearchParams();
        for (const [k, v] of sp.entries()) {
          if (!/^utm_/i.test(k) && k.toLowerCase() !== "fbclid") kept.append(k, v);
        }
        const query = kept.toString();
        let path = u.pathname || "/";
        if (path.length > 1 && path.endsWith("/")) path = path.slice(0, -1);
        return { key: `${host}${path}${query ? `?${query}` : ""}`, host };
      } catch {
        return { key: null, host: null };
      }
    };

    const mdLinksRaw = [];
    const bareLinksRaw = [];
    const md = /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g;
    let m;
    while ((m = md.exec(s)) !== null) {
      mdLinksRaw.push({ url: m[2], label: (m[1] || "").trim() });
    }
    const bare = /(https?:\/\/[^\s]+)/g;
    while ((m = bare.exec(s)) !== null) {
      bareLinksRaw.push({ url: m[0], label: m[0] });
    }

    const raw = [];
    if (mdLinksRaw.length) {
      raw.push(...mdLinksRaw);
      for (const it of bareLinksRaw) {
        try {
          const u = new URL(stripTrailingPunct(it.url));
          const host = (u.hostname || "").toLowerCase();
          const allowedHost =
            host === "bnidelta.com" ||
            host.endsWith(".bnidelta.com");
          const pathDepth = (u.pathname || "/").split("/").filter(Boolean).length;
          if (allowedHost && (u.search || pathDepth > 1)) {
            raw.push(it);
          }
        } catch { /* ignore */ }
      }
    } else {
      raw.push(...bareLinksRaw);
    }

    const results = [];
    const seen = new Set();
    for (const it of raw) {
      const cleanedUrl = stripTrailingPunct(it.url);
      const { key, host } = normalizeKey(cleanedUrl);
      if (!key || !host) continue;
      const allowedHost =
        host === "bnidelta.com" ||
        host.endsWith(".bnidelta.com");
      if (!allowedHost) continue;
      if (seen.has(key)) continue;
      seen.add(key);
      results.push({ url: cleanedUrl, label: it.label });
    }

    return results;
  }, []);

  const typeOutBotMessage = useCallback(
    (fullText) => {
      const text = String(fullText ?? "").trim();

      if (typingTimerRef.current) {
        const prevId = typingMessageIdRef.current;
        const prevFull = typingFullTextRef.current || "";
        if (prevId) {
          setMessages((prev) => {
            const updated = [...prev];
            const idx = updated.findIndex((m) => m.id === prevId);
            if (idx !== -1) {
              updated[idx] = { ...updated[idx], text: prevFull };
            }
            return updated;
          });
        }
        clearInterval(typingTimerRef.current);
        typingTimerRef.current = null;
      }
      typingMessageIdRef.current = null;
      typingFullTextRef.current = "";

      const len = text.length;
      if (len === 0) {
        return;
      }

      const id = crypto.randomUUID();
      typingMessageIdRef.current = id;
      typingFullTextRef.current = text;
      const links = extractLinks(text);
      setMessages((prev) => [...prev, { id, role: "bot", text: "", links }]);

      let i = 0;

      typingTimerRef.current = setInterval(() => {
        i += 1;
        const targetId = id;
        setMessages((prev) => {
          if (!prev.length) return prev;
          const updated = [...prev];
          const idx = updated.findIndex((m) => m.id === targetId);
          if (idx === -1) return prev;
          updated[idx] = { ...updated[idx], text: text.slice(0, i) };
          return updated;
        });

        scrollToBottom(false);

        if (i >= len) {
          clearInterval(typingTimerRef.current);
          typingTimerRef.current = null;
          typingMessageIdRef.current = null;
          playSound("receive");
        }
      }, typingSpeedMs);
    },
    [typingSpeedMs, extractLinks, scrollToBottom, playSound]
  );

  const startNewConversation = useCallback(() => {
    const id = crypto.randomUUID();
    setSessionId(id);
    setStarted(true);
    setSending(false);
    typeOutBotMessage(`Welcome to BNI Delta! I'm here to help you learn about our chapter and how you can grow your business through trusted referrals.`);
  }, [typeOutBotMessage]);

  useEffect(() => {
    if (open && !started) {
      startNewConversation();
    }
  }, [open, started, startNewConversation]);

  const sendMessage = useCallback(async () => {
    const display = String(input ?? "").trim();
    const message = normalizeInput(input);
    if (!message || !sessionId || sending) return;
    addMessage("user", display);
    unlockAudio();
    playSound("send");
    setInput("");
    setSending(true);

    const payload = {
      action: "sendMessage",
      sessionId,
      route: config.webhook.route,
      chatInput: message,
      metadata: { userId: "" },
    };

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      let data = null;
      try {
        data = await res.json();
      } catch (_) {
        data = null;
      }
      const botReply = Array.isArray(data) ? data?.[0]?.output : data?.output;
      setSending(false);
      typeOutBotMessage(botReply || "I'm here to help you learn about BNI Delta!");
    } catch (e) {
      setSending(false);
      addMessage("bot", "Sorry, there was a problem sending your message.");
    }
  }, [addMessage, config.webhook.route, input, normalizeInput, sending, sessionId, typeOutBotMessage, playSound, unlockAudio]);

  const sendQuickMessage = useCallback(
    async (quickText, sendText) => {
      const display = String(quickText || "").trim();
      const message = normalizeInput(sendText ?? quickText);
      if (!message || !sessionId || sending) return;
      addMessage("user", display);
      unlockAudio();
      playSound("send");
      setSending(true);

      const payload = {
        action: "sendMessage",
        sessionId,
        route: config.webhook.route,
        chatInput: message,
        metadata: { userId: "" },
      };

      try {
        const res = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        let data = null;
        try {
          data = await res.json();
        } catch (_) {
          data = null;
        }
        const botReply = Array.isArray(data) ? data?.[0]?.output : data?.output;
        setSending(false);
        typeOutBotMessage(botReply || "I'm here to help you learn about BNI Delta!");
      } catch (e) {
        setSending(false);
        addMessage("bot", "Sorry, there was a problem sending your message.");
      }
    },
    [addMessage, config.webhook.route, normalizeInput, sending, sessionId, typeOutBotMessage, playSound, unlockAudio]
  );

  const resetVisitForm = useCallback(() => {
    setVisitForm({
      fullName: "",
      email: "",
      phone: "",
      company: "",
      profession: "",
      message: "",
    });
    setVisitError("");
    setVisitErrors({});
    setVisitTouched({
      fullName: false,
      email: false,
      phone: false,
      company: false,
      profession: false,
      message: false,
    });
    setVisitSubmitAttempted(false);
    setVisitSending(false);
  }, []);

  const validateVisitForm = useCallback((values) => {
    const errors = {};
    const fullName = String(values.fullName || "").trim();
    const email = String(values.email || "").trim();
    const phone = String(values.phone || "").trim();
    const company = String(values.company || "").trim();
    const profession = String(values.profession || "").trim();
    const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
    const phoneOk = /^[+]?[\d\s().-]{7,}$/.test(phone);

    if (!fullName) errors.fullName = "Name is required.";
    if (!email) errors.email = "Email is required.";
    else if (!emailOk) errors.email = "Enter a valid email address.";
    if (!phone) errors.phone = "Phone number is required.";
    else if (!phoneOk) errors.phone = "Enter a valid phone number.";
    if (!company) errors.company = "Company name is required.";
    if (!profession) errors.profession = "Profession is required.";

    return errors;
  }, []);

  const openVisitForm = useCallback(() => {
    setVisitFormOpen(true);
    setVisitError("");
  }, []);

  const closeVisitForm = useCallback(() => {
    setVisitFormOpen(false);
    resetVisitForm();
  }, [resetVisitForm]);

  const handleVisitFieldChange = useCallback(
    (field, value) => {
      setVisitForm((prev) => {
        const next = { ...prev, [field]: value };
        if (visitSubmitAttempted || visitTouched[field]) {
          setVisitErrors(validateVisitForm(next));
        }
        return next;
      });
    },
    [visitSubmitAttempted, visitTouched, validateVisitForm]
  );

  const handleVisitFieldBlur = useCallback(
    (field) => {
      setVisitTouched((prev) => ({ ...prev, [field]: true }));
      setVisitErrors(validateVisitForm(visitForm));
    },
    [visitForm, validateVisitForm]
  );

  const submitVisitForm = useCallback(
    async (e) => {
      e.preventDefault();
      if (visitSending) return;

      const payload = {
        action: "visitRequest",
        sessionId,
        fullName: String(visitForm.fullName || "").trim(),
        email: String(visitForm.email || "").trim(),
        phone: String(visitForm.phone || "").trim(),
        company: String(visitForm.company || "").trim(),
        profession: String(visitForm.profession || "").trim(),
        message: String(visitForm.message || "").trim(),
      };

      setVisitSubmitAttempted(true);
      const nextErrors = validateVisitForm(payload);
      setVisitErrors(nextErrors);
      if (Object.keys(nextErrors).length > 0) {
        return;
      }

      setVisitSending(true);
      setVisitError("");

      try {
        const res = await fetch("/api/expert", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        if (!res.ok) {
          throw new Error("Failed");
        }
        setVisitSending(false);
        setVisitFormOpen(false);
        resetVisitForm();
        addMessage("bot", "Thank you for registering! Our leadership team will contact you shortly with meeting details.");
        playSound("receive");
      } catch (err) {
        setVisitSending(false);
        setVisitError("Sorry, we couldn't submit your registration. Please try again.");
      }
    },
    [addMessage, visitForm, visitSending, resetVisitForm, sessionId, playSound, validateVisitForm]
  );

  if (!mounted) return null;

  const containerStyle = {
    ...(isMobile
      ? {
          right: 16,
          bottom: 16,
          left: 16,
          width: "calc(100% - 32px)",
          height: "85vh",
          maxWidth: "420px",
          maxHeight: "85vh",
          borderRadius: 16,
          boxShadow: "0 10px 40px rgba(0, 0, 0, 0.15)",
          overflowY: "auto",
        }
      : null),
  };

  const brandName = (config.branding.name || "BNI Delta").trim() || "BNI Delta";
  const heroSubtext = `Learn how ${brandName} can help grow your business through trusted referrals.`;

  // BNI-specific quick reply options
  const quickReplyOptions = [
    {
      label: "How does BNI work?",
      send: "How does BNI work?",
      type: "message",
    },
    {
      label: "What happens at a meeting?",
      send: "What happens at a BNI meeting?",
      type: "message",
    },
    {
      label: "Register to visit",
      send: "I want to register to visit a meeting",
      type: "visit",
    },
  ];
  const showQuickReplies = messages.filter((m) => m.role === "user").length === 0;

  return (
    <div
      className="bni-chat-widget"
      style={{
        ["--bni-primary"]: config.style.primaryColor,
        ["--bni-secondary"]: config.style.secondaryColor,
        ["--bni-background"]: config.style.backgroundColor,
        ["--bni-text"]: config.style.fontColor,
      }}
    >
      <div
        className={`chat-container${open ? " open" : ""}${positionLeft ? " position-left" : ""}`}
        ref={containerRef}
        style={containerStyle}
      >
        <div className="chat-shell">
          {/* Header */}
          <div className="chat-header">
            <div className="brand-cluster">
              {config.branding.logo ? (
                <span className="brand-logo">
                  <img src={config.branding.logo} alt={brandName} />
                </span>
              ) : (
                <span className="brand-logo placeholder">{brandName.charAt(0)}</span>
              )}
              <div className="brand-text">
                <p className="brand-name">{brandName}</p>
                <p className="brand-meta">Ask us anything</p>
              </div>
            </div>
            <button
              className="close-button"
              aria-label="Close chat"
              onClick={() => setOpen(false)}
              type="button"
            >
              <svg viewBox="0 0 24 24" role="presentation">
                <path
                  d="M12 10.586 5.757 4.343 4.343 5.757 10.586 12l-6.243 6.243 1.414 1.414L12 13.414l6.243 6.243 1.414-1.414L13.414 12l6.243-6.243-1.414-1.414Z"
                  fill="currentColor"
                />
              </svg>
            </button>
          </div>

          {/* Welcome Banner */}
          <div className="welcome-banner">
            <p className="welcome-title">
              {config.branding.welcomeText || "Grow Your Business Through Trusted Referrals"}
            </p>
            <p className="welcome-subtitle">{heroSubtext}</p>
          </div>

          {/* Messages */}
          <div className="chat-messages" ref={messagesRef}>
            {messages.map((m, i) => {
              const isTypingMsg = Boolean(typingTimerRef.current) && m.id === typingMessageIdRef.current;
              const isLastBot = i === messages.length - 1 && m.role === "bot";

              let cta = null;
              if (
                m.role === "bot" &&
                Array.isArray(m.links) &&
                m.links.length > 0 &&
                !isTypingMsg
              ) {
                const createLabel = (lnk) => {
                  const cleanText = (t) =>
                    t
                      .replace(/[\)\]\}\>\.,!?:;]+$/g, "")
                      .replace(/^\s*(the|a|an)\s+/i, "")
                      .replace(/\b(page|webpage|site)\b/gi, "")
                      .replace(/\s{2,}/g, " ")
                      .trim();

                  const raw = cleanText(String(lnk.label || ""));
                  const looksLikeUrlish =
                    /https?:|:\/\//i.test(raw) || /\//.test(raw) || /\.[a-z]{2,}$/i.test(raw);
                  if (raw && raw !== lnk.url && !looksLikeUrlish) {
                    const title = raw.replace(/\b\w/g, (c) => c.toUpperCase());
                    return `Open ${title}`;
                  }
                  try {
                    const u = new URL(lnk.url);
                    const host = (u.hostname || "").replace(/^www\./, "");
                    const path = u.pathname || "/";
                    const segs = path.split("/").filter(Boolean);
                    if (segs.length === 0) {
                      const site = host.split(".")[0] || host;
                      const title = site.charAt(0).toUpperCase() + site.slice(1);
                      return `Open ${title}`;
                    }
                    const last = cleanText(
                      decodeURIComponent(segs[segs.length - 1]).replace(/[\-_]+/g, " ").replace(/\s+/g, " ")
                    );
                    const title = last.replace(/\b\w/g, (c) => c.toUpperCase());
                    return `Open ${title}`;
                  } catch (_) {
                    return "Open Link";
                  }
                };

                cta = (
                  <div className="message-actions">
                    {m.links.map((lnk, idx) => (
                      <button
                        key={`cta-${m.id || i}-${idx}`}
                        type="button"
                        className="link-action"
                        onClick={() => window.open(lnk.url, "_blank", "noopener,noreferrer")}
                        aria-label={createLabel(lnk)}
                        title={lnk.url}
                      >
                        {createLabel(lnk)}
                      </button>
                    ))}
                  </div>
                );
              }

              return (
                <React.Fragment key={m.id || i}>
                  <div
                    className={`chat-message ${m.role}`}
                    ref={isLastBot ? lastBotRef : null}
                    style={{ whiteSpace: "pre-wrap" }}
                  >
                    {isTypingMsg
                      ? sanitizeTypingDisplay(m.text)
                      : renderMessageWithLinks(m.text, { isTyping: false })}
                  </div>
                  {cta}
                </React.Fragment>
              );
            })}
            {hasFocus && !sending && input && (
              <div className="chat-message user typing-indicator">
                <span className="typing-dots">
                  <span className="dot" />
                  <span className="dot" />
                  <span className="dot" />
                </span>
              </div>
            )}
            {sending && (
              <div className="chat-message bot typing-indicator" ref={lastBotRef}>
                <span className="typing-dots">
                  <span className="dot" />
                  <span className="dot" />
                  <span className="dot" />
                </span>
              </div>
            )}
          </div>

          {/* Quick Replies */}
          {showQuickReplies && (
            <div className="quick-replies">
              {quickReplyOptions.map((option) => (
                <button
                  key={option.label}
                  type="button"
                  className="quick-reply"
                  disabled={sending}
                  onClick={() => {
                    if (option.type === "visit") {
                      openVisitForm();
                    } else {
                      sendQuickMessage(option.label, option.send);
                    }
                  }}
                  aria-label={option.label}
                >
                  {option.label}
                </button>
              ))}
            </div>
          )}

          {/* Input */}
          <div className="chat-input">
            <textarea
              placeholder={`Ask about ${brandName}...`}
              rows={1}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onFocus={() => setHasFocus(true)}
              onBlur={() => setHasFocus(false)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  sendMessage();
                }
              }}
            />
            <button type="button" onClick={sendMessage} disabled={sending}>
              <svg viewBox="0 0 24 24" role="presentation">
                <path d="M3.4 20.4 22 12 3.4 3.6 3 10l11 2-11 2z" fill="currentColor" />
              </svg>
            </button>
          </div>

          {/* Footer */}
          <div className="chat-footer">
            <a href={config.branding.poweredBy.link} target="_blank" rel="noopener noreferrer">
              {config.branding.poweredBy.text}
            </a>
          </div>
        </div>

        {/* Visit Registration Form Panel */}
        <div className={`visit-form-panel${visitFormOpen ? " open" : ""}`}>
          <div className="visit-form-header">
            <div>
              <p className="visit-form-title">Register to Visit</p>
              <p className="visit-form-subtitle">Every Tuesday, 6:30 AM - 8:30 AM</p>
            </div>
            <button
              type="button"
              className="visit-form-close"
              onClick={closeVisitForm}
              aria-label="Close registration form"
            >
              <svg viewBox="0 0 24 24" role="presentation">
                <path
                  d="M12 10.586 5.757 4.343 4.343 5.757 10.586 12l-6.243 6.243 1.414 1.414L12 13.414l6.243 6.243 1.414-1.414L13.414 12l6.243-6.243-1.414-1.414Z"
                  fill="currentColor"
                />
              </svg>
            </button>
          </div>
          <form className="visit-form-body" onSubmit={submitVisitForm} noValidate>
            <label className="visit-field">
              Name *
              <input
                type="text"
                value={visitForm.fullName}
                onChange={(e) => handleVisitFieldChange("fullName", e.target.value)}
                onBlur={() => handleVisitFieldBlur("fullName")}
                placeholder="Your full name"
                required
              />
              {(visitSubmitAttempted || visitTouched.fullName) && visitErrors.fullName && (
                <span className="visit-field-error">{visitErrors.fullName}</span>
              )}
            </label>
            <label className="visit-field">
              Email *
              <input
                type="email"
                value={visitForm.email}
                onChange={(e) => handleVisitFieldChange("email", e.target.value)}
                onBlur={() => handleVisitFieldBlur("email")}
                placeholder="your@email.com"
                required
              />
              {(visitSubmitAttempted || visitTouched.email) && visitErrors.email && (
                <span className="visit-field-error">{visitErrors.email}</span>
              )}
            </label>
            <label className="visit-field">
              Phone *
              <input
                type="tel"
                value={visitForm.phone}
                onChange={(e) => handleVisitFieldChange("phone", e.target.value)}
                onBlur={() => handleVisitFieldBlur("phone")}
                placeholder="Your phone number"
                required
              />
              {(visitSubmitAttempted || visitTouched.phone) && visitErrors.phone && (
                <span className="visit-field-error">{visitErrors.phone}</span>
              )}
            </label>
            <label className="visit-field">
              Company Name *
              <input
                type="text"
                value={visitForm.company}
                onChange={(e) => handleVisitFieldChange("company", e.target.value)}
                onBlur={() => handleVisitFieldBlur("company")}
                placeholder="Your company name"
                required
              />
              {(visitSubmitAttempted || visitTouched.company) && visitErrors.company && (
                <span className="visit-field-error">{visitErrors.company}</span>
              )}
            </label>
            <label className="visit-field">
              Profession *
              <input
                type="text"
                value={visitForm.profession}
                onChange={(e) => handleVisitFieldChange("profession", e.target.value)}
                onBlur={() => handleVisitFieldBlur("profession")}
                placeholder="e.g., Accountant, Builder, Marketing"
                required
              />
              {(visitSubmitAttempted || visitTouched.profession) && visitErrors.profession && (
                <span className="visit-field-error">{visitErrors.profession}</span>
              )}
            </label>
            <label className="visit-field">
              Message (Optional)
              <textarea
                rows={2}
                value={visitForm.message}
                onChange={(e) => handleVisitFieldChange("message", e.target.value)}
                onBlur={() => handleVisitFieldBlur("message")}
                placeholder="Any questions or comments?"
              />
            </label>
            {visitError && <p className="visit-form-error">{visitError}</p>}
            <button type="submit" className="visit-form-submit" disabled={visitSending}>
              {visitSending ? "Submitting..." : "Register Now"}
            </button>
            <p className="visit-form-note">Your info is sent only to the Leadership Team.</p>
          </form>
        </div>
      </div>

      {/* Toggle Button */}
      <button
        className={`chat-toggle${positionLeft ? " position-left" : ""}`}
        ref={toggleRef}
        onClick={() => {
          unlockAudio();
          setOpen((v) => !v);
        }}
        aria-expanded={open}
        aria-label="Open chat"
      >
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">
          <path d="M4 3h16a2 2 0 0 1 2 2v13.764a1 1 0 0 1-1.553.833l-4.894-3.263H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z" />
        </svg>
      </button>

      {/* BNI Light Theme Styles */}
      <style jsx>{`
        .bni-chat-widget {
          --primary: var(--bni-primary, #CF2030);
          --secondary: var(--bni-secondary, #2D2D2D);
          --background: var(--bni-background, #FFFFFF);
          --text: var(--bni-text, #4A4A4A);
          --light-grey: #F9F9F9;
          --border: #E5E5E5;
          --text-light: #6B6B6B;
          font-family: var(--font-inter, 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif);
          color: var(--text);
        }

        .chat-container {
          position: fixed;
          bottom: 24px;
          right: 24px;
          width: 400px;
          height: 600px;
          border-radius: 16px;
          background: var(--background);
          border: 1px solid var(--border);
          box-shadow: 0 20px 60px rgba(0, 0, 0, 0.15);
          overflow: hidden;
          display: flex;
          z-index: 1000;
          visibility: hidden;
          pointer-events: none;
          opacity: 0;
          transform: translateY(10px) scale(0.98);
          transform-origin: bottom right;
          will-change: opacity, transform;
          transition: opacity 0.3s ease, transform 0.3s ease, visibility 0.3s;
        }

        .chat-container.position-left {
          right: auto;
          left: 24px;
          transform-origin: bottom left;
        }

        .chat-container.open {
          visibility: visible;
          pointer-events: auto;
          opacity: 1;
          transform: translateY(0) scale(1);
        }

        .chat-shell {
          flex: 1;
          display: flex;
          flex-direction: column;
          background: var(--background);
          min-height: 100%;
          overflow: hidden;
        }

        /* Header */
        .chat-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: 16px 20px;
          background: var(--secondary);
          color: #fff;
        }

        .brand-cluster {
          display: flex;
          align-items: center;
          gap: 12px;
        }

        .brand-logo {
          width: 44px;
          height: 44px;
          border-radius: 8px;
          background: #fff;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          overflow: hidden;
        }

        .brand-logo img {
          width: 100%;
          height: 100%;
          object-fit: cover;
        }

        .brand-logo.placeholder {
          font-family: var(--font-montserrat, 'Montserrat', sans-serif);
          font-weight: 700;
          font-size: 20px;
          color: var(--primary);
        }

        .brand-text {
          display: flex;
          flex-direction: column;
          gap: 2px;
        }

        .brand-name {
          margin: 0;
          font-family: var(--font-montserrat, 'Montserrat', sans-serif);
          font-weight: 700;
          font-size: 16px;
          color: #fff;
        }

        .brand-meta {
          margin: 0;
          font-size: 12px;
          color: rgba(255, 255, 255, 0.8);
        }

        .close-button {
          border: none;
          background: rgba(255, 255, 255, 0.15);
          color: #fff;
          width: 32px;
          height: 32px;
          border-radius: 4px;
          cursor: pointer;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          transition: background 0.2s ease;
        }

        .close-button svg {
          width: 16px;
          height: 16px;
        }

        .close-button:hover {
          background: rgba(255, 255, 255, 0.25);
        }

        /* Welcome Banner */
        .welcome-banner {
          background: var(--light-grey);
          border-bottom: 1px solid var(--border);
          padding: 16px 20px;
        }

        .welcome-title {
          margin: 0 0 4px 0;
          font-family: var(--font-montserrat, 'Montserrat', sans-serif);
          font-size: 15px;
          font-weight: 600;
          color: var(--secondary);
        }

        .welcome-subtitle {
          margin: 0;
          font-size: 13px;
          color: var(--text-light);
        }

        /* Messages */
        .chat-messages {
          flex: 1;
          padding: 16px 20px;
          overflow-y: auto;
          display: flex;
          flex-direction: column;
          gap: 12px;
          background: var(--background);
        }

        .chat-message {
          padding: 12px 16px;
          border-radius: 12px;
          font-size: 14px;
          line-height: 1.5;
          width: fit-content;
          max-width: 85%;
          word-break: break-word;
        }

        .chat-message.user {
          background: var(--primary);
          color: #fff;
          align-self: flex-end;
          border-bottom-right-radius: 4px;
        }

        .chat-message.bot {
          background: var(--light-grey);
          color: var(--text);
          border: 1px solid var(--border);
          border-bottom-left-radius: 4px;
        }

        .chat-message.typing-indicator {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          min-height: 24px;
          padding: 10px 16px;
        }

        .typing-dots {
          display: inline-flex;
          gap: 5px;
        }

        .typing-dots .dot {
          width: 8px;
          height: 8px;
          background: var(--text-light);
          border-radius: 50%;
          opacity: 0.3;
          animation: blink 1.4s infinite both;
        }

        .chat-message.user .typing-dots .dot {
          background: #fff;
        }

        .typing-dots .dot:nth-child(2) { animation-delay: 0.2s; }
        .typing-dots .dot:nth-child(3) { animation-delay: 0.4s; }

        @keyframes blink {
          0%, 80%, 100% { opacity: 0.3; }
          40% { opacity: 1; }
        }

        .message-actions {
          display: flex;
          flex-wrap: wrap;
          gap: 8px;
          margin-top: -4px;
        }

        .link-action {
          border: none;
          border-radius: 4px;
          padding: 8px 16px;
          font-size: 13px;
          font-weight: 600;
          background: var(--primary);
          color: #fff;
          cursor: pointer;
          transition: background 0.2s ease, transform 0.2s ease;
        }

        .link-action:hover {
          background: #B01C2A;
          transform: translateY(-1px);
        }

        /* Quick Replies */
        .quick-replies {
          display: flex;
          flex-wrap: wrap;
          gap: 8px;
          padding: 0 20px 16px 20px;
        }

        .quick-reply {
          border: 1px solid var(--primary);
          background: transparent;
          border-radius: 4px;
          padding: 10px 16px;
          color: var(--primary);
          font-size: 13px;
          font-weight: 500;
          text-align: center;
          cursor: pointer;
          transition: all 0.2s ease;
        }

        .quick-reply:hover {
          background: var(--primary);
          color: #fff;
        }

        .quick-reply:disabled {
          opacity: 0.5;
          pointer-events: none;
        }

        /* Input */
        .chat-input {
          display: flex;
          gap: 12px;
          align-items: flex-end;
          padding: 16px 20px;
          border-top: 1px solid var(--border);
          background: var(--background);
        }

        .chat-input textarea {
          flex: 1;
          border: 1px solid var(--border);
          border-radius: 4px;
          resize: none;
          background: var(--light-grey);
          color: var(--text);
          font-family: inherit;
          font-size: 14px;
          padding: 12px 14px;
          min-height: 44px;
          outline: none;
          transition: border-color 0.2s ease, box-shadow 0.2s ease;
        }

        .chat-input textarea:focus {
          border-color: var(--primary);
          box-shadow: 0 0 0 2px rgba(207, 32, 48, 0.1);
        }

        .chat-input textarea::placeholder {
          color: var(--text-light);
        }

        .chat-input button {
          border: none;
          border-radius: 4px;
          width: 44px;
          height: 44px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          background: var(--primary);
          color: #fff;
          cursor: pointer;
          transition: background 0.2s ease, transform 0.2s ease;
        }

        .chat-input button svg {
          width: 20px;
          height: 20px;
        }

        .chat-input button:hover {
          background: #B01C2A;
        }

        .chat-input button:disabled {
          opacity: 0.6;
          cursor: not-allowed;
        }

        /* Footer */
        .chat-footer {
          text-align: center;
          padding: 12px 20px;
          font-size: 11px;
          color: var(--text-light);
          border-top: 1px solid var(--border);
          background: var(--light-grey);
        }

        .chat-footer a {
          color: var(--text-light);
          text-decoration: none;
          transition: color 0.2s ease;
        }

        .chat-footer a:hover {
          color: var(--primary);
        }

        /* Toggle Button */
        .chat-toggle {
          position: fixed;
          bottom: 24px;
          right: 24px;
          width: 60px;
          height: 60px;
          border-radius: 4px;
          border: none;
          background: var(--primary);
          color: #fff;
          display: flex;
          align-items: center;
          justify-content: center;
          cursor: pointer;
          box-shadow: 0 8px 24px rgba(207, 32, 48, 0.4);
          z-index: 999;
          transition: transform 0.2s ease, box-shadow 0.2s ease, background 0.2s ease;
        }

        .chat-toggle.position-left {
          right: auto;
          left: 24px;
        }

        .chat-toggle:hover {
          background: #B01C2A;
          transform: translateY(-2px);
          box-shadow: 0 12px 32px rgba(207, 32, 48, 0.5);
        }

        .chat-toggle svg {
          width: 26px;
          height: 26px;
          fill: currentColor;
        }

        /* Visit Form Panel */
        .visit-form-panel {
          position: absolute;
          top: 0;
          right: 0;
          height: 100%;
          width: 100%;
          background: var(--background);
          display: flex;
          flex-direction: column;
          transform: translateX(100%);
          opacity: 0;
          pointer-events: none;
          transition: transform 0.3s ease, opacity 0.25s ease;
          z-index: 2;
        }

        .visit-form-panel.open {
          transform: translateX(0);
          opacity: 1;
          pointer-events: auto;
        }

        .visit-form-header {
          display: flex;
          align-items: flex-start;
          justify-content: space-between;
          padding: 16px 20px;
          background: var(--secondary);
          color: #fff;
        }

        .visit-form-title {
          margin: 0 0 4px 0;
          font-family: var(--font-montserrat, 'Montserrat', sans-serif);
          font-size: 16px;
          font-weight: 700;
          color: #fff;
        }

        .visit-form-subtitle {
          margin: 0;
          font-size: 12px;
          color: rgba(255, 255, 255, 0.8);
        }

        .visit-form-close {
          border: none;
          background: rgba(255, 255, 255, 0.15);
          color: #fff;
          width: 32px;
          height: 32px;
          border-radius: 4px;
          cursor: pointer;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          transition: background 0.2s ease;
        }

        .visit-form-close:hover {
          background: rgba(255, 255, 255, 0.25);
        }

        .visit-form-close svg {
          width: 16px;
          height: 16px;
        }

        .visit-form-body {
          display: flex;
          flex-direction: column;
          gap: 14px;
          padding: 20px;
          flex: 1;
          overflow-y: auto;
        }

        .visit-field {
          display: flex;
          flex-direction: column;
          gap: 6px;
          font-size: 13px;
          font-weight: 500;
          color: var(--secondary);
        }

        .visit-field input,
        .visit-field textarea {
          width: 100%;
          box-sizing: border-box;
          border: 1px solid var(--border);
          border-radius: 4px;
          background: var(--light-grey);
          color: var(--text);
          padding: 12px 14px;
          font-size: 14px;
          font-family: inherit;
          transition: border-color 0.2s ease, box-shadow 0.2s ease;
        }

        .visit-field input:focus,
        .visit-field textarea:focus {
          outline: none;
          border-color: var(--primary);
          box-shadow: 0 0 0 2px rgba(207, 32, 48, 0.1);
        }

        .visit-field input::placeholder,
        .visit-field textarea::placeholder {
          color: var(--text-light);
        }

        .visit-form-error {
          margin: 0;
          font-size: 13px;
          color: var(--primary);
          font-weight: 500;
        }

        .visit-field-error {
          font-size: 12px;
          color: var(--primary);
        }

        .visit-form-submit {
          border: none;
          border-radius: 4px;
          padding: 14px 20px;
          background: var(--primary);
          color: #fff;
          font-size: 15px;
          font-weight: 600;
          cursor: pointer;
          transition: background 0.2s ease, transform 0.2s ease;
          margin-top: 8px;
        }

        .visit-form-submit:hover {
          background: #B01C2A;
        }

        .visit-form-submit:disabled {
          opacity: 0.6;
          cursor: not-allowed;
        }

        .visit-form-note {
          margin: 0;
          font-size: 11px;
          color: var(--text-light);
          text-align: center;
        }

        /* Mobile Responsive */
        @media (max-width: 640px) {
          .chat-container {
            right: 12px;
            bottom: 12px;
            left: 12px;
            width: calc(100% - 24px);
            max-width: 400px;
            height: 85vh;
            max-height: 85vh;
            border-radius: 12px;
          }

          .chat-container.position-left {
            left: 12px;
            right: 12px;
          }

          .chat-header,
          .welcome-banner,
          .chat-messages,
          .chat-input,
          .chat-footer {
            padding-left: 16px;
            padding-right: 16px;
          }

          .quick-replies {
            padding-left: 16px;
            padding-right: 16px;
          }

          .chat-toggle {
            bottom: 16px;
            right: 16px;
            width: 56px;
            height: 56px;
          }

          .chat-toggle.position-left {
            left: 16px;
            right: auto;
          }
        }

        @media (min-width: 641px) and (max-height: 700px) {
          .chat-container {
            top: 16px;
            bottom: 16px;
            height: auto;
            max-height: calc(100vh - 32px);
          }

          .chat-messages {
            flex: 1;
            min-height: 200px;
          }
        }
      `}</style>
    </div>
  );
}

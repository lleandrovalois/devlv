/* =========================================================
   ASSISTENTE VIRTUAL DEVLV (Robozinho + Triagem Gemini API)
   ========================================================= */
(function initDevLvAssistant() {
    const WHATSAPP_NUMBER = '5591987325580';
    const GREETING_DISMISSED_KEY = 'devlv_bot_greeting_dismissed';

    const INITIAL_QUICK_REPLIES = [
        'Sistema web sob medida',
        'MVP ou produto SaaS',
        'Automação e WhatsApp',
        'Gestão de produto digital'
    ];

    const launcherBtn = document.getElementById('botLauncherBtn');
    const greetingBubble = document.getElementById('botGreeting');
    const greetingTextBtn = document.getElementById('botGreetingOpenBtn');
    const greetingCloseBtn = document.getElementById('botGreetingCloseBtn');
    const chatPanel = document.getElementById('botPanel');
    const closePanelBtn = document.getElementById('botCloseBtn');
    const resetChatBtn = document.getElementById('botResetBtn');
    const messagesEl = document.getElementById('botMessages');
    const quickRepliesEl = document.getElementById('botQuickReplies');
    const chatForm = document.getElementById('botForm');
    const chatInput = document.getElementById('botInput');
    const sendBtn = document.getElementById('botSendBtn');

    if (!launcherBtn || !chatPanel || !messagesEl || !chatForm || !chatInput) return;

    let isOpen = false;
    let isBusy = false;
    let sessionId = createSessionId();
    let previousInteractionId = null;
    let history = [];
    let leadSavedForSession = false;

    function createSessionId() {
        if (window.crypto && typeof window.crypto.randomUUID === 'function') {
            return window.crypto.randomUUID();
        }
        return `sess-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
    }

    function scrollToBottom() {
        messagesEl.scrollTop = messagesEl.scrollHeight;
    }

    function dismissGreeting(persist = true) {
        if (greetingBubble) {
            greetingBubble.classList.add('hidden');
        }
        if (persist) {
            try {
                sessionStorage.setItem(GREETING_DISMISSED_KEY, '1');
            } catch {
                // Ignora modo privado
            }
        }
    }

    function setPanelOpen(open) {
        isOpen = open;
        launcherBtn.setAttribute('aria-expanded', String(open));
        chatPanel.classList.toggle('hidden', !open);
        if (open) {
            dismissGreeting(true);
            chatPanel.classList.add('bot-panel-anim');
            if (messagesEl.children.length === 0) {
                renderWelcomeState();
            }
            scrollToBottom();
            setTimeout(() => chatInput.focus(), 60);
        }
    }

    function appendMessageBubble(role, text) {
        const wrapper = document.createElement('div');
        wrapper.className = role === 'user' ? 'flex justify-end' : 'flex justify-start';

        const bubble = document.createElement('div');
        bubble.className = role === 'user'
            ? 'max-w-[85%] rounded-2xl rounded-br-md px-3.5 py-2.5 text-xs sm:text-sm leading-relaxed bg-[#fa6e2a] text-[#141518] font-medium whitespace-pre-wrap break-words'
            : 'max-w-[88%] rounded-2xl rounded-bl-md px-3.5 py-2.5 text-xs sm:text-sm leading-relaxed bg-[#191a1e] border border-[#27282e] text-zinc-100 whitespace-pre-wrap break-words';
        bubble.textContent = text;

        wrapper.appendChild(bubble);
        messagesEl.appendChild(wrapper);
        scrollToBottom();
        return wrapper;
    }

    function showTypingIndicator() {
        const wrapper = document.createElement('div');
        wrapper.id = 'botTypingIndicator';
        wrapper.className = 'flex justify-start';
        wrapper.setAttribute('aria-label', 'Assistente digitando');

        const bubble = document.createElement('div');
        bubble.className = 'inline-flex items-center gap-1.5 rounded-2xl rounded-bl-md px-4 py-3 bg-[#191a1e] border border-[#27282e]';

        for (let i = 0; i < 3; i++) {
            const dot = document.createElement('span');
            dot.className = 'bot-typing-dot w-1.5 h-1.5 rounded-full bg-[#fa6e2a]';
            bubble.appendChild(dot);
        }

        wrapper.appendChild(bubble);
        messagesEl.appendChild(wrapper);
        scrollToBottom();
        return wrapper;
    }

    function removeTypingIndicator() {
        const el = document.getElementById('botTypingIndicator');
        if (el) el.remove();
    }

    function renderQuickReplies(options) {
        if (!quickRepliesEl) return;
        quickRepliesEl.replaceChildren();

        if (!Array.isArray(options) || options.length === 0) {
            quickRepliesEl.classList.add('hidden');
            return;
        }

        quickRepliesEl.classList.remove('hidden');
        options.forEach(label => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.textContent = label;
            btn.className = 'px-3 py-1.5 rounded-xl text-xs bg-[#191a1e] hover:bg-[#fa6e2a] text-zinc-200 hover:text-[#141518] border border-[#27282e] hover:border-[#fa6e2a] transition-colors cursor-pointer';
            btn.addEventListener('click', () => {
                if (!isBusy) {
                    sendMessage(label);
                }
            });
            quickRepliesEl.appendChild(btn);
        });
    }

    function renderBriefCard(brief, savedToServer) {
        const card = document.createElement('div');
        card.className = 'rounded-2xl p-4 bg-[#111215] border border-[#fa6e2a]/45 space-y-3';

        const header = document.createElement('div');
        header.className = 'flex items-center justify-between gap-2';

        const badge = document.createElement('span');
        badge.className = 'font-mono text-[10px] uppercase tracking-[0.16em] text-[#fa6e2a] font-semibold';
        badge.textContent = 'Demanda Consolidada';

        const statusTag = document.createElement('span');
        statusTag.className = 'font-mono text-[10px] text-emerald-400';
        statusTag.textContent = savedToServer ? 'Registrada ✓' : 'Pronta para envio';

        header.append(badge, statusTag);
        card.appendChild(header);

        const rows = [
            ['Frente', brief.service_type],
            ['Cliente', brief.client_contact ? `${brief.client_name} (${brief.client_contact})` : brief.client_name],
            ['Resumo', brief.summary],
            ['Resultado esperado', brief.expected_outcome],
            ['Prazo / urgência', brief.urgency]
        ];

        const dl = document.createElement('dl');
        dl.className = 'space-y-1.5 text-xs';

        rows.forEach(([label, value]) => {
            if (!value) return;
            const row = document.createElement('div');
            const dt = document.createElement('dt');
            dt.className = 'inline font-mono text-[11px] text-[#9ca3af]';
            dt.textContent = `${label}: `;
            const dd = document.createElement('dd');
            dd.className = 'inline text-zinc-100';
            dd.textContent = value;
            row.append(dt, dd);
            dl.appendChild(row);
        });

        if (Array.isArray(brief.pain_points) && brief.pain_points.length > 0) {
            const row = document.createElement('div');
            const dt = document.createElement('dt');
            dt.className = 'inline font-mono text-[11px] text-[#9ca3af]';
            dt.textContent = 'Pontos atuais: ';
            const dd = document.createElement('dd');
            dd.className = 'inline text-zinc-100';
            dd.textContent = brief.pain_points.join(' · ');
            row.append(dt, dd);
            dl.appendChild(row);
        }

        card.appendChild(dl);

        const actions = document.createElement('div');
        actions.className = 'flex flex-col sm:flex-row gap-2 pt-1';

        const waText = brief.whatsapp_message || `Olá Leandro! Vim pelo assistente da DevLv.\n\nResumo: ${brief.summary}`;
        const waLink = document.createElement('a');
        waLink.href = `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(waText)}`;
        waLink.target = '_blank';
        waLink.rel = 'noopener noreferrer';
        waLink.className = 'flex-1 inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-semibold bg-[#fa6e2a] hover:bg-[#ea580c] text-[#141518] transition-colors';
        waLink.textContent = 'Enviar no WhatsApp ↗';

        const copyBtn = document.createElement('button');
        copyBtn.type = 'button';
        copyBtn.className = 'inline-flex items-center justify-center px-3 py-2.5 rounded-xl text-xs font-mono bg-[#191a1e] hover:bg-[#22242a] text-zinc-200 border border-[#27282e] transition-colors cursor-pointer';
        copyBtn.textContent = 'Copiar';
        copyBtn.addEventListener('click', async () => {
            try {
                await navigator.clipboard.writeText(waText);
                copyBtn.textContent = 'Copiado ✓';
                setTimeout(() => { copyBtn.textContent = 'Copiar'; }, 2000);
            } catch {
                copyBtn.textContent = 'Erro';
            }
        });

        actions.append(waLink, copyBtn);
        card.appendChild(actions);

        messagesEl.appendChild(card);
        scrollToBottom();
    }

    async function persistConsolidatedLead(brief, mode) {
        if (window.location.protocol === 'file:') return false;
        try {
            const resp = await fetch('/api/leads', {
                method: 'POST',
                credentials: 'same-origin',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ sessionId, mode, brief })
            });
            if (resp.ok) {
                leadSavedForSession = true;
                window.dispatchEvent(new CustomEvent('devlv:lead-saved'));
                return true;
            }
        } catch {
            // Falha silenciosa: visitante ainda pode enviar direto no WhatsApp
        }
        return false;
    }

    function renderWelcomeState() {
        messagesEl.replaceChildren();
        const welcome = 'Olá! Sou o assistente da DevLv. Posso entender o que você precisa em poucas perguntas e montar uma demanda pronta para o Leandro.\n\nPor onde prefere começar?';
        appendMessageBubble('assistant', welcome);
        history = [{ role: 'assistant', text: welcome }];
        renderQuickReplies(INITIAL_QUICK_REPLIES);
    }

    function resetConversation() {
        sessionId = createSessionId();
        previousInteractionId = null;
        leadSavedForSession = false;
        renderWelcomeState();
        chatInput.focus();
    }

    async function sendMessage(rawText) {
        const text = rawText.trim();
        if (!text || isBusy) return;

        isBusy = true;
        chatInput.value = '';
        chatInput.disabled = true;
        sendBtn.disabled = true;
        renderQuickReplies([]);

        appendMessageBubble('user', text);
        const historySnapshot = history.slice(-14);
        history.push({ role: 'user', text });

        showTypingIndicator();

        try {
            if (window.location.protocol === 'file:') {
                throw new Error('offline');
            }

            const resp = await fetch('/api/assistant/chat', {
                method: 'POST',
                credentials: 'same-origin',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    message: text,
                    previousInteractionId,
                    history: historySnapshot
                })
            });

            const data = await resp.json().catch(() => ({}));
            removeTypingIndicator();

            if (!resp.ok) {
                appendMessageBubble('assistant', data.error || 'Tive um contratempo agora. Você pode chamar o Leandro direto no WhatsApp!');
                return;
            }

            if (data.interaction_id) {
                previousInteractionId = data.interaction_id;
            }

            const replyText = data.reply || 'Recebido! Pode me contar mais um detalhe?';
            appendMessageBubble('assistant', replyText);
            history.push({ role: 'assistant', text: replyText });

            if (data.ready && data.brief && data.brief.summary) {
                const saved = await persistConsolidatedLead(data.brief, data.mode || 'guided');
                renderBriefCard(data.brief, saved || leadSavedForSession);
            }

            renderQuickReplies(data.quick_replies || []);
        } catch {
            removeTypingIndicator();
            appendMessageBubble('assistant', 'Não consegui conectar ao assistente agora. Se preferir, pode chamar o Leandro direto no WhatsApp pelo botão "Pedir orçamento" no topo.');
        } finally {
            isBusy = false;
            chatInput.disabled = false;
            sendBtn.disabled = false;
            chatInput.focus();
        }
    }

    // Eventos
    launcherBtn.addEventListener('click', () => setPanelOpen(!isOpen));
    if (closePanelBtn) closePanelBtn.addEventListener('click', () => setPanelOpen(false));
    if (resetChatBtn) resetChatBtn.addEventListener('click', resetConversation);
    if (greetingTextBtn) greetingTextBtn.addEventListener('click', () => setPanelOpen(true));
    if (greetingCloseBtn) greetingCloseBtn.addEventListener('click', () => dismissGreeting(true));

    chatForm.addEventListener('submit', (e) => {
        e.preventDefault();
        sendMessage(chatInput.value);
    });

    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && isOpen) {
            setPanelOpen(false);
            launcherBtn.focus();
        }
    });

    // Balão discreto de boas-vindas após 3.5 segundos (1x por sessão)
    let alreadyDismissed = false;
    try {
        alreadyDismissed = sessionStorage.getItem(GREETING_DISMISSED_KEY) === '1';
    } catch {
        alreadyDismissed = false;
    }

    if (!alreadyDismissed && greetingBubble) {
        setTimeout(() => {
            if (!isOpen) {
                greetingBubble.classList.remove('hidden');
                greetingBubble.classList.add('bot-panel-anim');
            }
        }, 3500);
    }
})();

/* =========================================================
   1. PLANO CARTESIANO + EXATAMENTE UM (1) PONTO LARANJA LENTO
   ========================================================= */
(function initCartesianBackground() {
    const canvas = document.getElementById('cartesianCanvas');
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const GRID_SIZE = 72;         // Espaçamento amplo e limpo
    const TRAIL_MAX_POINTS = 110; // Rastro longo, suave e elegante
    const POINT_SPEED = 0.65;     // Velocidade bem lenta e relaxante

    const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');

    let width = 0;
    let height = 0;
    let dpr = 1;
    let rafId = null;

    const DIRS = [
        { dx: 1, dy: 0 },
        { dx: -1, dy: 0 },
        { dx: 0, dy: 1 },
        { dx: 0, dy: -1 }
    ];

    let pulse = null;

    function resize() {
        dpr = Math.min(window.devicePixelRatio || 1, 2);
        width = window.innerWidth;
        height = window.innerHeight;
        canvas.width = Math.floor(width * dpr);
        canvas.height = Math.floor(height * dpr);
        canvas.style.width = `${width}px`;
        canvas.style.height = `${height}px`;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

        if (reducedMotionQuery.matches) {
            drawGrid();
        }
    }

    function spawnSinglePulse() {
        const cols = Math.max(2, Math.floor(width / GRID_SIZE));
        const rows = Math.max(2, Math.floor(height / GRID_SIZE));
        const startX = Math.floor(cols * 0.25) * GRID_SIZE;
        const startY = Math.floor(rows * 0.35) * GRID_SIZE;

        pulse = {
            x: startX,
            y: startY,
            dx: 1,
            dy: 0,
            stepsToTurn: 3 + Math.floor(Math.random() * 4),
            distInCell: 0,
            trail: [{ x: startX, y: startY }]
        };
    }

    function drawGrid() {
        ctx.fillStyle = '#111215';
        ctx.fillRect(0, 0, width, height);

        const cols = Math.ceil(width / GRID_SIZE);
        const rows = Math.ceil(height / GRID_SIZE);

        ctx.beginPath();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.035)';
        ctx.lineWidth = 1;

        for (let i = 0; i <= cols; i++) {
            const x = i * GRID_SIZE + 0.5;
            ctx.moveTo(x, 0);
            ctx.lineTo(x, height);
        }

        for (let j = 0; j <= rows; j++) {
            const y = j * GRID_SIZE + 0.5;
            ctx.moveTo(0, y);
            ctx.lineTo(width, y);
        }

        ctx.stroke();
    }

    function updateAndDrawPulse() {
        if (!pulse) return;

        pulse.x += pulse.dx * POINT_SPEED;
        pulse.y += pulse.dy * POINT_SPEED;
        pulse.distInCell += POINT_SPEED;

        if (pulse.distInCell >= GRID_SIZE) {
            pulse.x = Math.round(pulse.x / GRID_SIZE) * GRID_SIZE;
            pulse.y = Math.round(pulse.y / GRID_SIZE) * GRID_SIZE;
            pulse.distInCell = 0;
            pulse.stepsToTurn--;

            if (pulse.stepsToTurn <= 0) {
                const perpendicular = DIRS.filter(d => d.dx !== pulse.dx && d.dx !== -pulse.dx);
                const safeDirs = perpendicular.filter(d => {
                    const nextX = pulse.x + d.dx * GRID_SIZE * 2;
                    const nextY = pulse.y + d.dy * GRID_SIZE * 2;
                    return nextX > 0 && nextX < width && nextY > 0 && nextY < height;
                });
                const choices = safeDirs.length > 0 ? safeDirs : perpendicular;
                const nextDir = choices[Math.floor(Math.random() * choices.length)];
                pulse.dx = nextDir.dx;
                pulse.dy = nextDir.dy;
                pulse.stepsToTurn = 2 + Math.floor(Math.random() * 5);
            }
        }

        if (pulse.x < -GRID_SIZE || pulse.x > width + GRID_SIZE || pulse.y < -GRID_SIZE || pulse.y > height + GRID_SIZE) {
            spawnSinglePulse();
            return;
        }

        pulse.trail.push({ x: pulse.x, y: pulse.y });
        if (pulse.trail.length > TRAIL_MAX_POINTS) {
            pulse.trail.shift();
        }

        const len = pulse.trail.length;
        for (let i = 1; i < len; i++) {
            const prev = pulse.trail[i - 1];
            const curr = pulse.trail[i];
            const progress = i / len;

            ctx.beginPath();
            ctx.moveTo(prev.x + 0.5, prev.y + 0.5);
            ctx.lineTo(curr.x + 0.5, curr.y + 0.5);
            ctx.strokeStyle = `rgba(250, 110, 42, ${Math.pow(progress, 1.6) * 0.65})`;
            ctx.lineWidth = 1.2 + progress * 1.4;
            ctx.lineCap = 'round';
            ctx.stroke();
        }

        const headX = pulse.x + 0.5;
        const headY = pulse.y + 0.5;
        const glow = ctx.createRadialGradient(headX, headY, 1, headX, headY, 16);
        glow.addColorStop(0, 'rgba(255, 225, 200, 0.9)');
        glow.addColorStop(0.3, 'rgba(250, 110, 42, 0.55)');
        glow.addColorStop(1, 'rgba(250, 110, 42, 0)');
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(headX, headY, 16, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#fff5ed';
        ctx.beginPath();
        ctx.arc(headX, headY, 2.4, 0, Math.PI * 2);
        ctx.fill();
    }

    function animate() {
        drawGrid();
        updateAndDrawPulse();
        rafId = requestAnimationFrame(animate);
    }

    function start() {
        if (reducedMotionQuery.matches) {
            drawGrid();
            return;
        }
        if (rafId === null) {
            rafId = requestAnimationFrame(animate);
        }
    }

    function stop() {
        if (rafId !== null) {
            cancelAnimationFrame(rafId);
            rafId = null;
        }
    }

    window.addEventListener('resize', resize);

    document.addEventListener('visibilitychange', () => {
        if (document.hidden) {
            stop();
        } else {
            start();
        }
    });

    reducedMotionQuery.addEventListener('change', (e) => {
        if (e.matches) {
            stop();
            drawGrid();
        } else {
            spawnSinglePulse();
            start();
        }
    });

    resize();
    spawnSinglePulse();
    start();
})();

/* =========================================================
   2. MENU MOBILE ACESSÍVEL
   ========================================================= */
(function initMobileMenu() {
    const toggleBtn = document.getElementById('mobileMenuBtn');
    const mobileNav = document.getElementById('mobileNav');
    const iconOpen = document.getElementById('menuIconOpen');
    const iconClose = document.getElementById('menuIconClose');
    if (!toggleBtn || !mobileNav) return;

    function setOpen(open) {
        toggleBtn.setAttribute('aria-expanded', String(open));
        toggleBtn.setAttribute('aria-label', open ? 'Fechar menu de navegação' : 'Abrir menu de navegação');
        mobileNav.classList.toggle('hidden', !open);
        if (iconOpen && iconClose) {
            iconOpen.classList.toggle('hidden', open);
            iconClose.classList.toggle('hidden', !open);
        }
    }

    toggleBtn.addEventListener('click', () => {
        const isOpen = toggleBtn.getAttribute('aria-expanded') === 'true';
        setOpen(!isOpen);
    });

    mobileNav.querySelectorAll('.mobile-nav-link').forEach(link => {
        link.addEventListener('click', () => setOpen(false));
    });

    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && toggleBtn.getAttribute('aria-expanded') === 'true') {
            setOpen(false);
            toggleBtn.focus();
        }
    });

    window.addEventListener('resize', () => {
        if (window.innerWidth >= 768 && toggleBtn.getAttribute('aria-expanded') === 'true') {
            setOpen(false);
        }
    });
})();

/* =========================================================
   3. PORTFÓLIO PERSISTENTE NO SERVIDOR + MODO EDIÇÃO PRIVADO
   ========================================================= */
(function initPortfolioApp() {
    const DEFAULT_PROJECTS = [
        {
            id: 'klynner-pro',
            title: 'Klynner PRO',
            category: 'Ferramentas',
            status: 'ONLINE',
            description: 'Junte, divida, comprima e organize PDFs direto no navegador, sem instalar nada. Feito para quem lida com documento todo dia e quer resolver em segundos.',
            url: 'https://klynner.com.br'
        },
        {
            id: 'flow',
            title: 'Flow',
            category: 'SaaS',
            status: 'ONLINE',
            description: 'Gestão de equipes de software sem planilha paralela: PDI, histórias de usuário e contagem de pontos de função (IFPUG/SISP) em um só lugar, com histórico auditável para contratos e auditorias.',
            url: 'https://flow.klynner.com.br/'
        }
    ];

    const CATEGORIES = ['Todos', 'Web App', 'SaaS', 'E-commerce', 'Ferramentas'];

    let activeCategory = 'Todos';
    let isAuthenticated = false;
    let isEditMode = false;
    let projects = DEFAULT_PROJECTS.map(item => ({ ...item }));

    // Referências DOM — Portfólio
    const categoryFiltersEl = document.getElementById('categoryFilters');
    const searchInputEl = document.getElementById('searchInput');
    const projectsGridEl = document.getElementById('projectsGrid');
    const emptyStateEl = document.getElementById('emptyState');
    const editModeBanner = document.getElementById('editModeBanner');
    const addProjectBtn = document.getElementById('addProjectBtn');
    const openLeadsBtn = document.getElementById('openLeadsBtn');
    const leadsNewCountEl = document.getElementById('leadsNewCount');
    const openAiConfigBtn = document.getElementById('openAiConfigBtn');
    const changePasswordBtn = document.getElementById('changePasswordBtn');
    const resetProjectsBtn = document.getElementById('resetProjectsBtn');
    const logoutBtn = document.getElementById('logoutBtn');
    const toastContainer = document.getElementById('toastContainer');

    // Referências DOM — Modal Demandas (Privado)
    const leadsModal = document.getElementById('leadsModal');
    const closeLeadsBtn = document.getElementById('closeLeadsBtn');
    const leadsListEl = document.getElementById('leadsList');
    const leadsEmptyStateEl = document.getElementById('leadsEmptyState');

    // Referências DOM — Modal IA Gemini (Privado)
    const aiConfigModal = document.getElementById('aiConfigModal');
    const closeAiConfigBtn = document.getElementById('closeAiConfigBtn');
    const aiConfigStatusEl = document.getElementById('aiConfigStatus');
    const aiConfigForm = document.getElementById('aiConfigForm');
    const geminiApiKeyInput = document.getElementById('geminiApiKeyInput');
    const geminiModelInput = document.getElementById('geminiModelInput');
    const aiConfigFeedbackEl = document.getElementById('aiConfigFeedback');
    const testAiConfigBtn = document.getElementById('testAiConfigBtn');
    const saveAiConfigBtn = document.getElementById('saveAiConfigBtn');

    let leads = [];

    // Referências DOM — Modal Projeto
    const projectModal = document.getElementById('projectModal');
    const modalTitleEl = document.getElementById('modalTitle');
    const closeModalBtn = document.getElementById('closeModalBtn');
    const cancelModalBtn = document.getElementById('cancelModalBtn');
    const saveProjectBtn = document.getElementById('saveProjectBtn');
    const projectForm = document.getElementById('projectForm');
    const projectIdInput = document.getElementById('projectId');
    const projTitleInput = document.getElementById('projTitle');
    const projCategoryInput = document.getElementById('projCategory');
    const projStatusInput = document.getElementById('projStatus');
    const projUrlInput = document.getElementById('projUrl');
    const projDescInput = document.getElementById('projDesc');

    // Referências DOM — Modal Login
    const loginModal = document.getElementById('loginModal');
    const closeLoginBtn = document.getElementById('closeLoginBtn');
    const cancelLoginBtn = document.getElementById('cancelLoginBtn');
    const loginForm = document.getElementById('loginForm');
    const adminPasswordInput = document.getElementById('adminPassword');
    const loginErrorEl = document.getElementById('loginError');
    const loginSubmitBtn = document.getElementById('loginSubmitBtn');

    // Referências DOM — Modal Alterar Senha
    const passwordModal = document.getElementById('passwordModal');
    const closePasswordBtn = document.getElementById('closePasswordBtn');
    const cancelPasswordBtn = document.getElementById('cancelPasswordBtn');
    const passwordForm = document.getElementById('passwordForm');
    const currentPasswordInput = document.getElementById('currentPassword');
    const newPasswordInput = document.getElementById('newPassword');
    const confirmPasswordInput = document.getElementById('confirmPassword');
    const passwordErrorEl = document.getElementById('passwordError');
    const passwordSubmitBtn = document.getElementById('passwordSubmitBtn');

    function sanitizeUrl(rawUrl) {
        try {
            const parsed = new URL(rawUrl);
            if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
                return parsed.href;
            }
        } catch {
            return null;
        }
        return null;
    }

    function showToast(message) {
        const toast = document.createElement('div');
        toast.className = 'toast-anim pointer-events-auto flex items-center gap-2.5 px-4 py-2.5 rounded-xl bg-[#191a1e] border border-[#27282e] text-xs font-mono text-white shadow-xl';

        const dot = document.createElement('span');
        dot.className = 'w-1.5 h-1.5 rounded-full bg-[#fa6e2a] shrink-0';
        dot.setAttribute('aria-hidden', 'true');

        const text = document.createElement('span');
        text.textContent = message;

        toast.append(dot, text);
        toastContainer.appendChild(toast);

        setTimeout(() => {
            toast.style.opacity = '0';
            toast.style.transition = 'opacity 0.25s ease';
            setTimeout(() => toast.remove(), 260);
        }, 2800);
    }

    async function apiRequest(path, options = {}) {
        const headers = { ...(options.headers || {}) };
        if (options.body !== undefined) {
            headers['Content-Type'] = 'application/json';
        }

        const response = await fetch(path, {
            method: options.method || 'GET',
            credentials: 'same-origin',
            cache: 'no-store',
            headers,
            body: options.body !== undefined ? JSON.stringify(options.body) : undefined
        });

        let data = {};
        try {
            data = await response.json();
        } catch {
            data = {};
        }

        return { ok: response.ok, status: response.status, data };
    }

    function handleUnauthorized() {
        isAuthenticated = false;
        setEditMode(false);
        closeDialog(projectModal);
        closeDialog(passwordModal);
        if (leadsModal) closeDialog(leadsModal);
        if (aiConfigModal) closeDialog(aiConfigModal);
        showToast('Sessão expirada. Faça login novamente.');
        openLoginModal();
    }

    function updateEditModeUI() {
        if (isEditMode && isAuthenticated) {
            editModeBanner.classList.remove('hidden');
            addProjectBtn.classList.remove('hidden');
        } else {
            editModeBanner.classList.add('hidden');
            addProjectBtn.classList.add('hidden');
        }
    }

    function setEditMode(enabled) {
        isEditMode = Boolean(enabled && isAuthenticated);
        updateEditModeUI();
        renderProjects();
        if (isEditMode) {
            fetchLeads(true);
        }
    }

    function hasAdminTriggerInUrl() {
        const params = new URLSearchParams(window.location.search);
        const hash = window.location.hash.toLowerCase();
        return params.has('admin') || params.has('edit') || hash === '#admin' || hash === '#editar';
    }

    function clearAdminTriggerFromUrl() {
        try {
            const url = new URL(window.location.href);
            url.searchParams.delete('admin');
            url.searchParams.delete('edit');
            if (url.hash.toLowerCase() === '#admin' || url.hash.toLowerCase() === '#editar') {
                url.hash = '';
            }
            window.history.replaceState({}, '', url.pathname + url.search + url.hash);
        } catch {
            // Ignora em ambientes sem history API
        }
    }

    function formatStatusLabel(status) {
        if (status === 'BETA') return 'Beta';
        if (status === 'DEV') return 'Em dev';
        return 'Online';
    }

    async function fetchProjects(silent = true) {
        if (window.location.protocol === 'file:') {
            renderProjects();
            return;
        }
        try {
            const res = await apiRequest('/api/projects');
            if (res.ok && Array.isArray(res.data.projects)) {
                projects = res.data.projects;
                renderProjects();
            }
        } catch {
            if (!silent) {
                showToast('Não foi possível sincronizar com o servidor.');
            }
        }
    }

    async function fetchAuthStatus() {
        const requestedAdmin = hasAdminTriggerInUrl();
        if (requestedAdmin) {
            clearAdminTriggerFromUrl();
        }

        if (window.location.protocol === 'file:') {
            if (requestedAdmin) {
                openLoginModal();
            }
            return;
        }

        try {
            const res = await apiRequest('/api/auth/status');
            if (res.ok) {
                isAuthenticated = Boolean(res.data.authenticated);
                if (isAuthenticated) {
                    setEditMode(true);
                } else {
                    setEditMode(false);
                    if (requestedAdmin) {
                        openLoginModal();
                    }
                }
            }
        } catch {
            // Mantém estado atual offline
        }
    }

    function createIconSvg(pathD, classes = 'w-3.5 h-3.5') {
        const ns = 'http://www.w3.org/2000/svg';
        const svg = document.createElementNS(ns, 'svg');
        svg.setAttribute('class', classes);
        svg.setAttribute('fill', 'none');
        svg.setAttribute('stroke', 'currentColor');
        svg.setAttribute('viewBox', '0 0 24 24');
        svg.setAttribute('aria-hidden', 'true');

        const path = document.createElementNS(ns, 'path');
        path.setAttribute('stroke-linecap', 'round');
        path.setAttribute('stroke-linejoin', 'round');
        path.setAttribute('stroke-width', '2');
        path.setAttribute('d', pathD);

        svg.appendChild(path);
        return svg;
    }

    function renderCategoryFilters() {
        categoryFiltersEl.replaceChildren();

        CATEGORIES.forEach(cat => {
            const active = cat === activeCategory;
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.textContent = cat;
            btn.setAttribute('aria-pressed', String(active));
            btn.className = `whitespace-nowrap px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                active
                    ? 'bg-[#fa6e2a] text-[#141518] font-semibold'
                    : 'bg-[#191a1e]/70 text-[#9ca3af] hover:text-white border border-[#27282e]'
            }`;
            btn.addEventListener('click', () => {
                activeCategory = cat;
                renderCategoryFilters();
                renderProjects();
            });
            categoryFiltersEl.appendChild(btn);
        });
    }

    function buildProjectCard(project) {
        const safeHref = sanitizeUrl(project.url) || '#';

        const article = document.createElement('article');
        article.className = 'minimal-card rounded-2xl p-6 sm:p-7 flex flex-col justify-between group';

        const topWrap = document.createElement('div');

        const metaRow = document.createElement('div');
        metaRow.className = 'flex items-center justify-between gap-2 mb-4';

        const categorySpan = document.createElement('span');
        categorySpan.className = 'font-mono text-[11px] text-[#9ca3af] tracking-wider';
        categorySpan.textContent = isEditMode && isAuthenticated
            ? project.category
            : `${project.category} · ${formatStatusLabel(project.status)}`;

        metaRow.appendChild(categorySpan);

        if (isEditMode && isAuthenticated) {
            const actionsWrap = document.createElement('div');
            actionsWrap.className = 'flex items-center gap-1.5';

            const editBtn = document.createElement('button');
            editBtn.type = 'button';
            editBtn.setAttribute('aria-label', `Editar ${project.title}`);
            editBtn.title = 'Editar';
            editBtn.className = 'p-1.5 rounded-lg bg-[#111215] hover:bg-[#fa6e2a] text-[#9ca3af] hover:text-[#141518] border border-[#27282e] transition-colors cursor-pointer';
            editBtn.appendChild(createIconSvg('M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z'));
            editBtn.addEventListener('click', () => openProjectModal(project.id));

            const deleteBtn = document.createElement('button');
            deleteBtn.type = 'button';
            deleteBtn.setAttribute('aria-label', `Excluir ${project.title}`);
            deleteBtn.title = 'Excluir';
            deleteBtn.className = 'p-1.5 rounded-lg bg-[#111215] hover:bg-rose-500 text-[#9ca3af] hover:text-white border border-[#27282e] transition-colors cursor-pointer';
            deleteBtn.appendChild(createIconSvg('M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16'));
            deleteBtn.addEventListener('click', () => deleteProject(project.id));

            actionsWrap.append(editBtn, deleteBtn);
            metaRow.appendChild(actionsWrap);
        }

        const heading = document.createElement('h3');
        heading.className = 'text-xl font-bold text-white group-hover:text-[#fa6e2a] transition-colors mb-2';
        heading.textContent = project.title;

        const desc = document.createElement('p');
        desc.className = 'text-sm text-[#9ca3af] leading-relaxed mb-6';
        desc.textContent = project.description;

        topWrap.append(metaRow, heading, desc);

        const footerRow = document.createElement('div');
        footerRow.className = 'pt-4 border-t border-[#27282e]/70 flex items-center justify-between gap-4';

        const urlPreview = document.createElement('span');
        urlPreview.className = 'font-mono text-[11px] text-[#9ca3af] truncate max-w-[160px]';
        urlPreview.textContent = project.url.replace(/^https?:\/\//, '').replace(/\/$/, '');

        const ctaText = `Acessar o ${project.title}`;
        const link = document.createElement('a');
        link.href = safeHref;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.setAttribute('aria-label', `${ctaText} (abre em nova aba)`);
        link.className = 'shrink-0 inline-flex items-center gap-1 text-sm font-medium text-[#fa6e2a] hover:text-white transition-colors';

        const linkLabel = document.createElement('span');
        linkLabel.textContent = ctaText;

        const linkArrow = document.createElement('span');
        linkArrow.setAttribute('aria-hidden', 'true');
        linkArrow.textContent = '↗';

        link.append(linkLabel, linkArrow);
        footerRow.append(urlPreview, link);

        article.append(topWrap, footerRow);
        return article;
    }

    function renderProjects() {
        const query = (searchInputEl.value || '').toLowerCase().trim();

        const filtered = projects.filter(p => {
            const matchCat = activeCategory === 'Todos' || p.category === activeCategory;
            const matchQuery = !query ||
                p.title.toLowerCase().includes(query) ||
                p.description.toLowerCase().includes(query) ||
                p.category.toLowerCase().includes(query);
            return matchCat && matchQuery;
        });

        projectsGridEl.replaceChildren();

        if (filtered.length === 0) {
            emptyStateEl.classList.remove('hidden');
            return;
        }

        emptyStateEl.classList.add('hidden');
        const fragment = document.createDocumentFragment();
        filtered.forEach(project => fragment.appendChild(buildProjectCard(project)));
        projectsGridEl.appendChild(fragment);
    }

    function openDialog(dialogEl) {
        if (!dialogEl.open) {
            dialogEl.showModal();
        }
    }

    function closeDialog(dialogEl) {
        if (dialogEl.open) {
            dialogEl.close();
        }
    }

    function openLoginModal() {
        if (window.location.protocol === 'file:') {
            showToast('O Modo Edição protegido requer o servidor (https://devlv.com.br).');
            return;
        }
        loginForm.reset();
        loginErrorEl.textContent = '';
        loginErrorEl.classList.add('hidden');
        openDialog(loginModal);
        adminPasswordInput.focus();
    }

    function openPasswordModal() {
        if (!isAuthenticated) {
            openLoginModal();
            return;
        }
        passwordForm.reset();
        passwordErrorEl.textContent = '';
        passwordErrorEl.classList.add('hidden');
        openDialog(passwordModal);
        currentPasswordInput.focus();
    }

    function openProjectModal(editId = null) {
        if (!isAuthenticated) {
            openLoginModal();
            return;
        }

        projectForm.reset();

        if (editId) {
            const project = projects.find(item => item.id === editId);
            if (!project) return;
            modalTitleEl.textContent = 'Editar Aplicação';
            projectIdInput.value = project.id;
            projTitleInput.value = project.title;
            projCategoryInput.value = project.category;
            projStatusInput.value = project.status || 'ONLINE';
            projUrlInput.value = project.url;
            projDescInput.value = project.description;
        } else {
            modalTitleEl.textContent = 'Nova Aplicação';
            projectIdInput.value = '';
            projStatusInput.value = 'ONLINE';
        }

        openDialog(projectModal);
        projTitleInput.focus();
    }

    async function handleLoginSubmit(event) {
        event.preventDefault();
        loginErrorEl.classList.add('hidden');
        loginSubmitBtn.disabled = true;

        try {
            const res = await apiRequest('/api/auth/login', {
                method: 'POST',
                body: { password: adminPasswordInput.value }
            });

            if (res.ok && res.data.authenticated) {
                isAuthenticated = true;
                closeDialog(loginModal);
                setEditMode(true);
                showToast('Modo Edição desbloqueado.');
                return;
            }

            loginErrorEl.textContent = res.data.error || 'Falha ao autenticar.';
            loginErrorEl.classList.remove('hidden');
            adminPasswordInput.select();
        } catch {
            loginErrorEl.textContent = 'Erro de conexão com o servidor.';
            loginErrorEl.classList.remove('hidden');
        } finally {
            loginSubmitBtn.disabled = false;
        }
    }

    async function handleLogout() {
        try {
            await apiRequest('/api/auth/logout', { method: 'POST', body: {} });
        } catch {
            // Encerra estado local mesmo em caso de rede instável
        }
        isAuthenticated = false;
        setEditMode(false);
        showToast('Modo Edição bloqueado.');
    }

    async function handlePasswordSubmit(event) {
        event.preventDefault();
        passwordErrorEl.classList.add('hidden');

        const currentPassword = currentPasswordInput.value;
        const newPassword = newPasswordInput.value;
        const confirmPassword = confirmPasswordInput.value;

        if (newPassword !== confirmPassword) {
            passwordErrorEl.textContent = 'A confirmação não coincide com a nova senha.';
            passwordErrorEl.classList.remove('hidden');
            confirmPasswordInput.focus();
            return;
        }

        passwordSubmitBtn.disabled = true;
        try {
            const res = await apiRequest('/api/auth/password', {
                method: 'POST',
                body: { currentPassword, newPassword }
            });

            if (res.status === 401 && res.data.error && res.data.error.includes('obrigatória')) {
                handleUnauthorized();
                return;
            }

            if (res.ok) {
                closeDialog(passwordModal);
                showToast('Senha atualizada com sucesso!');
                return;
            }

            passwordErrorEl.textContent = res.data.error || 'Não foi possível alterar a senha.';
            passwordErrorEl.classList.remove('hidden');
        } catch {
            passwordErrorEl.textContent = 'Erro de conexão com o servidor.';
            passwordErrorEl.classList.remove('hidden');
        } finally {
            passwordSubmitBtn.disabled = false;
        }
    }

    async function saveProject(event) {
        event.preventDefault();

        const id = projectIdInput.value;
        const title = projTitleInput.value.trim();
        const category = projCategoryInput.value;
        const status = projStatusInput.value;
        const rawUrl = projUrlInput.value.trim();
        const validUrl = sanitizeUrl(rawUrl);
        const description = projDescInput.value.trim();

        if (!validUrl) {
            showToast('Informe uma URL válida começando com https:// ou http://');
            projUrlInput.focus();
            return;
        }

        saveProjectBtn.disabled = true;
        try {
            const res = id
                ? await apiRequest(`/api/projects/${encodeURIComponent(id)}`, {
                    method: 'PUT',
                    body: { title, category, status, url: validUrl, description }
                })
                : await apiRequest('/api/projects', {
                    method: 'POST',
                    body: { title, category, status, url: validUrl, description }
                });

            if (res.status === 401) {
                handleUnauthorized();
                return;
            }

            if (!res.ok) {
                showToast(res.data.error || 'Erro ao salvar aplicação.');
                return;
            }

            if (Array.isArray(res.data.projects)) {
                projects = res.data.projects;
            }
            renderProjects();
            closeDialog(projectModal);
            showToast(id ? 'Alteração publicada no servidor!' : 'Aplicação publicada no servidor!');
        } catch {
            showToast('Erro de conexão ao salvar.');
        } finally {
            saveProjectBtn.disabled = false;
        }
    }

    async function deleteProject(id) {
        try {
            const res = await apiRequest(`/api/projects/${encodeURIComponent(id)}`, {
                method: 'DELETE'
            });

            if (res.status === 401) {
                handleUnauthorized();
                return;
            }

            if (!res.ok) {
                showToast(res.data.error || 'Erro ao remover aplicação.');
                return;
            }

            if (Array.isArray(res.data.projects)) {
                projects = res.data.projects;
            }
            renderProjects();
            showToast('Aplicação removida do servidor.');
        } catch {
            showToast('Erro de conexão ao remover.');
        }
    }

    async function resetDefaultProjects() {
        try {
            const res = await apiRequest('/api/projects/reset', {
                method: 'POST',
                body: {}
            });

            if (res.status === 401) {
                handleUnauthorized();
                return;
            }

            if (!res.ok) {
                showToast(res.data.error || 'Erro ao restaurar lista padrão.');
                return;
            }

            if (Array.isArray(res.data.projects)) {
                projects = res.data.projects;
            }
            renderProjects();
            showToast('Lista padrão restaurada no servidor.');
        } catch {
            showToast('Erro de conexão ao restaurar.');
        }
    }

    function formatLeadDate(iso) {
        try {
            return new Intl.DateTimeFormat('pt-BR', {
                dateStyle: 'short',
                timeStyle: 'short'
            }).format(new Date(iso));
        } catch {
            return iso || '';
        }
    }

    function updateLeadsBadge() {
        if (!leadsNewCountEl) return;
        const newCount = leads.filter(item => item.status === 'NEW').length;
        leadsNewCountEl.textContent = String(newCount);
    }

    function renderLeads() {
        if (!leadsListEl || !leadsEmptyStateEl) return;
        updateLeadsBadge();
        leadsListEl.replaceChildren();

        if (leads.length === 0) {
            leadsEmptyStateEl.classList.remove('hidden');
            return;
        }

        leadsEmptyStateEl.classList.add('hidden');
        const statusMeta = {
            NEW: { label: 'Nova', cls: 'bg-[#fa6e2a]/20 text-[#fa6e2a] border-[#fa6e2a]/40' },
            CONTACTED: { label: 'Atendida', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' },
            ARCHIVED: { label: 'Arquivada', cls: 'bg-zinc-700/30 text-zinc-400 border-zinc-600/40' }
        };

        leads.forEach(lead => {
            const brief = lead.brief || {};
            const card = document.createElement('article');
            card.className = 'rounded-xl p-4 bg-[#111215] border border-[#27282e] space-y-2.5';

            const top = document.createElement('div');
            top.className = 'flex flex-wrap items-center justify-between gap-2';

            const titleWrap = document.createElement('div');
            const nameEl = document.createElement('h2');
            nameEl.className = 'text-sm font-bold text-white';
            nameEl.textContent = brief.client_contact
                ? `${brief.client_name || 'Visitante'} · ${brief.client_contact}`
                : (brief.client_name || 'Visitante');
            const metaEl = document.createElement('p');
            metaEl.className = 'text-[11px] font-mono text-[#9ca3af]';
            metaEl.textContent = `${brief.service_type || 'Outro'} · ${formatLeadDate(lead.createdAt)} · ${lead.mode === 'gemini' ? 'Gemini' : 'Guiado'}`;
            titleWrap.append(nameEl, metaEl);

            const st = statusMeta[lead.status] || statusMeta.NEW;
            const badge = document.createElement('span');
            badge.className = `px-2 py-0.5 rounded-md border font-mono text-[10px] ${st.cls}`;
            badge.textContent = st.label;

            top.append(titleWrap, badge);
            card.appendChild(top);

            if (brief.summary) {
                const summaryEl = document.createElement('p');
                summaryEl.className = 'text-xs text-zinc-200 leading-relaxed';
                summaryEl.textContent = brief.summary;
                card.appendChild(summaryEl);
            }

            if (Array.isArray(brief.pain_points) && brief.pain_points.length > 0) {
                const painsEl = document.createElement('p');
                painsEl.className = 'text-[11px] text-[#9ca3af]';
                painsEl.textContent = `Pontos atuais: ${brief.pain_points.join(' · ')}`;
                card.appendChild(painsEl);
            }

            if (brief.expected_outcome || brief.urgency) {
                const extraEl = document.createElement('p');
                extraEl.className = 'text-[11px] font-mono text-[#9ca3af]';
                const parts = [];
                if (brief.expected_outcome) parts.push(`Objetivo: ${brief.expected_outcome}`);
                if (brief.urgency) parts.push(`Prazo: ${brief.urgency}`);
                extraEl.textContent = parts.join(' | ');
                card.appendChild(extraEl);
            }

            const actions = document.createElement('div');
            actions.className = 'flex flex-wrap items-center gap-2 pt-2 border-t border-[#27282e]/70';

            const waText = brief.whatsapp_message || brief.summary || '';
            const copyBtn = document.createElement('button');
            copyBtn.type = 'button';
            copyBtn.className = 'px-2.5 py-1 rounded-lg text-[11px] font-mono bg-[#191a1e] hover:bg-[#22242a] text-zinc-200 border border-[#27282e] cursor-pointer';
            copyBtn.textContent = 'Copiar resumo';
            copyBtn.addEventListener('click', async () => {
                try {
                    await navigator.clipboard.writeText(waText);
                    showToast('Resumo copiado!');
                } catch {
                    showToast('Não foi possível copiar.');
                }
            });

            const nextStatus = lead.status === 'NEW' ? 'CONTACTED' : (lead.status === 'CONTACTED' ? 'ARCHIVED' : 'NEW');
            const nextLabel = lead.status === 'NEW' ? 'Marcar atendida' : (lead.status === 'CONTACTED' ? 'Arquivar' : 'Reabrir');
            const toggleBtn = document.createElement('button');
            toggleBtn.type = 'button';
            toggleBtn.className = 'px-2.5 py-1 rounded-lg text-[11px] font-mono bg-[#191a1e] hover:bg-[#fa6e2a] text-[#fa6e2a] hover:text-[#141518] border border-[#27282e] cursor-pointer';
            toggleBtn.textContent = nextLabel;
            toggleBtn.addEventListener('click', () => updateLeadStatus(lead.id, nextStatus));

            const delBtn = document.createElement('button');
            delBtn.type = 'button';
            delBtn.className = 'ml-auto px-2.5 py-1 rounded-lg text-[11px] font-mono bg-[#191a1e] hover:bg-rose-500 text-[#9ca3af] hover:text-white border border-[#27282e] cursor-pointer';
            delBtn.textContent = 'Excluir';
            delBtn.addEventListener('click', () => deleteLead(lead.id));

            actions.append(copyBtn, toggleBtn, delBtn);
            card.appendChild(actions);
            leadsListEl.appendChild(card);
        });
    }

    async function fetchLeads(silent = true) {
        if (!isAuthenticated || window.location.protocol === 'file:') return;
        try {
            const res = await apiRequest('/api/leads');
            if (res.status === 401) {
                if (!silent) handleUnauthorized();
                return;
            }
            if (res.ok && Array.isArray(res.data.leads)) {
                leads = res.data.leads;
                renderLeads();
            }
        } catch {
            if (!silent) showToast('Erro ao carregar demandas.');
        }
    }

    async function updateLeadStatus(id, status) {
        try {
            const res = await apiRequest(`/api/leads/${encodeURIComponent(id)}`, {
                method: 'PUT',
                body: { status }
            });
            if (res.status === 401) {
                handleUnauthorized();
                return;
            }
            if (res.ok && Array.isArray(res.data.leads)) {
                leads = res.data.leads;
                renderLeads();
                showToast('Status da demanda atualizado.');
            }
        } catch {
            showToast('Erro ao atualizar demanda.');
        }
    }

    async function deleteLead(id) {
        try {
            const res = await apiRequest(`/api/leads/${encodeURIComponent(id)}`, { method: 'DELETE' });
            if (res.status === 401) {
                handleUnauthorized();
                return;
            }
            if (res.ok && Array.isArray(res.data.leads)) {
                leads = res.data.leads;
                renderLeads();
                showToast('Demanda removida.');
            }
        } catch {
            showToast('Erro ao remover demanda.');
        }
    }

    async function openLeadsModal() {
        if (!isAuthenticated || !leadsModal) {
            openLoginModal();
            return;
        }
        await fetchLeads(false);
        openDialog(leadsModal);
    }

    async function openAiConfigModal() {
        if (!isAuthenticated || !aiConfigModal) {
            openLoginModal();
            return;
        }
        aiConfigForm.reset();
        aiConfigFeedbackEl.classList.add('hidden');
        aiConfigStatusEl.textContent = 'Carregando...';
        openDialog(aiConfigModal);

        try {
            const res = await apiRequest('/api/admin/ai-config');
            if (res.status === 401) {
                handleUnauthorized();
                return;
            }
            if (res.ok) {
                if (res.data.model) {
                    geminiModelInput.value = res.data.model;
                }
                aiConfigStatusEl.textContent = res.data.configured
                    ? `Status: Ativo (${res.data.model}) · chave ${res.data.maskedKey}`
                    : 'Status: Chave não configurada (usando triagem guiada)';
            }
        } catch {
            aiConfigStatusEl.textContent = 'Não foi possível consultar o status.';
        }
    }

    async function handleAiConfigSave(event) {
        event.preventDefault();
        aiConfigFeedbackEl.classList.add('hidden');
        saveAiConfigBtn.disabled = true;

        try {
            const res = await apiRequest('/api/admin/ai-config', {
                method: 'POST',
                body: {
                    apiKey: geminiApiKeyInput.value.trim(),
                    model: geminiModelInput.value
                }
            });
            if (res.status === 401) {
                handleUnauthorized();
                return;
            }
            if (res.ok) {
                geminiApiKeyInput.value = '';
                aiConfigStatusEl.textContent = res.data.configured
                    ? `Status: Ativo (${res.data.model}) · chave ${res.data.maskedKey}`
                    : 'Status: Chave removida (usando triagem guiada)';
                showToast(res.data.configured ? 'Gemini API ativada!' : 'Chave removida.');
            } else {
                aiConfigFeedbackEl.textContent = res.data.error || 'Erro ao salvar configuração.';
                aiConfigFeedbackEl.className = 'text-xs font-mono text-rose-400';
                aiConfigFeedbackEl.classList.remove('hidden');
            }
        } catch {
            aiConfigFeedbackEl.textContent = 'Erro de conexão com o servidor.';
            aiConfigFeedbackEl.className = 'text-xs font-mono text-rose-400';
            aiConfigFeedbackEl.classList.remove('hidden');
        } finally {
            saveAiConfigBtn.disabled = false;
        }
    }

    async function handleAiConfigTest() {
        aiConfigFeedbackEl.classList.add('hidden');
        testAiConfigBtn.disabled = true;
        try {
            const res = await apiRequest('/api/admin/ai-config/test', {
                method: 'POST',
                body: {
                    apiKey: geminiApiKeyInput.value.trim(),
                    model: geminiModelInput.value
                }
            });
            if (res.status === 401) {
                handleUnauthorized();
                return;
            }
            aiConfigFeedbackEl.textContent = res.data.message || res.data.error || 'Teste concluído.';
            aiConfigFeedbackEl.className = res.ok
                ? 'text-xs font-mono text-emerald-400'
                : 'text-xs font-mono text-rose-400';
            aiConfigFeedbackEl.classList.remove('hidden');
        } catch {
            aiConfigFeedbackEl.textContent = 'Erro de conexão ao testar.';
            aiConfigFeedbackEl.className = 'text-xs font-mono text-rose-400';
            aiConfigFeedbackEl.classList.remove('hidden');
        } finally {
            testAiConfigBtn.disabled = false;
        }
    }

    const allDialogs = [projectModal, loginModal, passwordModal, leadsModal, aiConfigModal].filter(Boolean);

    // Fallback de light-dismiss para navegadores sem suporte a <dialog closedby="any"> (ex: Safari)
    if (!('closedBy' in HTMLDialogElement.prototype)) {
        const isOutside = (e, dialog) => {
            const r = dialog.getBoundingClientRect();
            return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
        };
        allDialogs.forEach(dialog => {
            let pressedOutside = false;
            dialog.addEventListener('pointerdown', (e) => {
                pressedOutside = isOutside(e, dialog);
            });
            dialog.addEventListener('pointerup', (e) => {
                if (pressedOutside && isOutside(e, dialog)) {
                    closeDialog(dialog);
                }
            });
        });
    }

    allDialogs.forEach(dialog => {
        dialog.addEventListener('close', () => {
            dialog.returnValue = '';
        });
    });

    // Atalho privado (Ctrl+Shift+E) e rota hash (#admin) para acessar Modo Edição sem botão público
    document.addEventListener('keydown', (e) => {
        if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'e') {
            e.preventDefault();
            if (!isAuthenticated) {
                openLoginModal();
            } else {
                setEditMode(!isEditMode);
            }
        }
    });

    window.addEventListener('hashchange', () => {
        if (hasAdminTriggerInUrl()) {
            clearAdminTriggerFromUrl();
            if (!isAuthenticated) {
                openLoginModal();
            } else {
                setEditMode(true);
            }
        }
    });

    addProjectBtn.addEventListener('click', () => openProjectModal());
    if (openLeadsBtn) openLeadsBtn.addEventListener('click', openLeadsModal);
    if (closeLeadsBtn && leadsModal) closeLeadsBtn.addEventListener('click', () => closeDialog(leadsModal));
    if (openAiConfigBtn) openAiConfigBtn.addEventListener('click', openAiConfigModal);
    if (closeAiConfigBtn && aiConfigModal) closeAiConfigBtn.addEventListener('click', () => closeDialog(aiConfigModal));
    if (aiConfigForm) aiConfigForm.addEventListener('submit', handleAiConfigSave);
    if (testAiConfigBtn) testAiConfigBtn.addEventListener('click', handleAiConfigTest);
    window.addEventListener('devlv:lead-saved', () => {
        if (isAuthenticated) fetchLeads(true);
    });
    changePasswordBtn.addEventListener('click', openPasswordModal);
    resetProjectsBtn.addEventListener('click', resetDefaultProjects);
    logoutBtn.addEventListener('click', handleLogout);

    closeModalBtn.addEventListener('click', () => closeDialog(projectModal));
    cancelModalBtn.addEventListener('click', () => closeDialog(projectModal));
    projectForm.addEventListener('submit', saveProject);

    closeLoginBtn.addEventListener('click', () => closeDialog(loginModal));
    cancelLoginBtn.addEventListener('click', () => closeDialog(loginModal));
    loginForm.addEventListener('submit', handleLoginSubmit);

    closePasswordBtn.addEventListener('click', () => closeDialog(passwordModal));
    cancelPasswordBtn.addEventListener('click', () => closeDialog(passwordModal));
    passwordForm.addEventListener('submit', handlePasswordSubmit);

    searchInputEl.addEventListener('input', renderProjects);

    // Replicação automática ao retornar para a aba
    document.addEventListener('visibilitychange', () => {
        if (!document.hidden && !projectModal.open) {
            fetchProjects(true);
        }
    });

    // Inicialização
    renderCategoryFilters();
    renderProjects();
    Promise.all([fetchProjects(true), fetchAuthStatus()]);
})();

/**
 * Amies Studio Beauty - Sistema de Fidelidade
 * Front-end conectado à API real (Node.js + PostgreSQL).
 */

// ==========================================================================
// 1. ESTADO E CHAMADAS À API
// ==========================================================================

let authToken = localStorage.getItem('amies_token') || null;
let currentUser = null;
let tempSignupPhone = null;

async function api(path, options = {}) {
    const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
    if (authToken) headers['Authorization'] = `Bearer ${authToken}`;

    const res = await fetch(path, { ...options, headers });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Ocorreu um erro. Tente novamente.');
    return data;
}

// ==========================================================================
// 2. UTILITÁRIOS E FORMATAÇÕES
// ==========================================================================

// Evita XSS: nunca insira texto vindo do usuário/banco direto no HTML sem escapar
function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str ?? '';
    return div.innerHTML;
}

function cleanPhone(phoneStr) {
    return (phoneStr || '').replace(/\D/g, '');
}

function formatPhone(phoneStr) {
    const numbers = cleanPhone(phoneStr);
    if (numbers.length === 11) {
        return `(${numbers.slice(0, 2)}) ${numbers.slice(2, 7)}-${numbers.slice(7)}`;
    } else if (numbers.length === 10) {
        return `(${numbers.slice(0, 2)}) ${numbers.slice(2, 6)}-${numbers.slice(6)}`;
    }
    return phoneStr;
}

function applyPhoneMask(inputElement) {
    inputElement.addEventListener('input', (e) => {
        let value = cleanPhone(e.target.value);
        if (value.length > 11) value = value.slice(0, 11);

        let formatted = '';
        if (value.length > 0) {
            formatted = '(' + value.slice(0, 2);
            if (value.length > 2) {
                formatted += ') ' + value.slice(2, 7);
                if (value.length > 7) {
                    formatted += '-' + value.slice(7, 11);
                }
            }
        }
        e.target.value = formatted;
    });
}

function validatePasswordStrength(password) {
    const hasLetters = /[a-zA-Z]/.test(password);
    const hasNumbers = /[0-9]/.test(password);
    const hasSpecial = /[^a-zA-Z0-9]/.test(password);
    return password.length >= 6 && hasLetters && hasNumbers && hasSpecial;
}

function formatDateDisplay(dateStr) {
    if (!dateStr) return '';
    const d = new Date(dateStr);
    if (isNaN(d)) return dateStr;
    const dd = String(d.getUTCDate()).padStart(2, '0');
    const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
    const yyyy = d.getUTCFullYear();
    return `${dd}/${mm}/${yyyy}`;
}

function formatCurrency(value) {
    return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value);
}

function showToast(message, type = 'success') {
    const toast = document.createElement('div');
    toast.className = `toast-message ${type}`;
    toast.textContent = message;

    toast.style.position = 'fixed';
    toast.style.bottom = '20px';
    toast.style.right = '20px';
    toast.style.padding = '14px 24px';
    toast.style.borderRadius = '8px';
    toast.style.color = '#fff';
    toast.style.fontFamily = 'var(--font-body)';
    toast.style.fontSize = '14px';
    toast.style.fontWeight = '600';
    toast.style.zIndex = '9999';
    toast.style.boxShadow = '0 10px 25px rgba(0,0,0,0.15)';
    toast.style.transition = 'all 0.3s ease';
    toast.style.opacity = '0';
    toast.style.transform = 'translateY(20px)';

    if (type === 'success') toast.style.backgroundColor = 'var(--success)';
    else if (type === 'error') toast.style.backgroundColor = 'var(--danger)';
    else toast.style.backgroundColor = 'var(--text-primary)';

    document.body.appendChild(toast);

    setTimeout(() => {
        toast.style.opacity = '1';
        toast.style.transform = 'translateY(0)';
    }, 50);

    setTimeout(() => {
        toast.style.opacity = '0';
        toast.style.transform = 'translateY(20px)';
        setTimeout(() => toast.remove(), 300);
    }, 3500);
}

// ==========================================================================
// 3. ROTEAMENTO DE TELAS
// ==========================================================================

function showScreen(screenId) {
    document.querySelectorAll('.screen').forEach(screen => {
        screen.classList.add('hidden');
    });
    const target = document.getElementById(screenId);
    if (target) {
        target.classList.remove('hidden');
        window.scrollTo(0, 0);
    }
}

// ==========================================================================
// 4. FLUXO DE LOGIN E CADASTRO
// ==========================================================================

document.getElementById('login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const phoneInput = document.getElementById('login-phone').value;
    const passwordInput = document.getElementById('login-password').value;

    try {
        const data = await api('/api/auth/login', {
            method: 'POST',
            body: JSON.stringify({ phone: phoneInput, password: passwordInput })
        });
        authToken = data.token;
        currentUser = data.user;
        localStorage.setItem('amies_token', authToken);

        showToast(`Bem-vinda, ${currentUser.name}!`);
        document.getElementById('login-form').reset();

        if (currentUser.role === 'master') {
            await renderAdminDashboard();
            showScreen('admin-screen');
        } else {
            await renderClientDashboard();
            showScreen('client-screen');
        }
    } catch (err) {
        showToast(err.message, 'error');
    }
});

document.getElementById('signup-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = document.getElementById('signup-name').value.trim();
    const phone = document.getElementById('signup-phone').value;
    const password = document.getElementById('signup-password').value;
    const confirmPassword = document.getElementById('signup-confirm-password').value;

    if (password !== confirmPassword) {
        showToast('As senhas digitadas não coincidem!', 'error');
        return;
    }
    if (!validatePasswordStrength(password)) {
        showToast('Sua senha deve conter pelo menos 6 caracteres, contendo letras, números e caracteres especiais.', 'error');
        return;
    }

    try {
        const data = await api('/api/auth/signup/request', {
            method: 'POST',
            body: JSON.stringify({ name, phone, password, confirmPassword })
        });

        tempSignupPhone = data.phone;

        document.getElementById('sms-modal-phone').textContent = formatPhone(data.phone);
        document.getElementById('sms-simulated-code').textContent = data.simulatedCode;

        document.querySelectorAll('.sms-digit').forEach(input => input.value = '');
        openModal('sms-modal');
        document.querySelectorAll('.sms-digit')[0].focus();
    } catch (err) {
        showToast(err.message, 'error');
    }
});

const smsDigits = document.querySelectorAll('.sms-digit');
smsDigits.forEach((digitInput, idx) => {
    digitInput.addEventListener('input', () => {
        digitInput.value = digitInput.value.replace(/\D/g, '');
        if (digitInput.value && idx < smsDigits.length - 1) {
            smsDigits[idx + 1].focus();
        }
    });

    digitInput.addEventListener('keydown', (e) => {
        if (e.key === 'Backspace' && !digitInput.value && idx > 0) {
            smsDigits[idx - 1].focus();
        }
    });
});

document.getElementById('sms-btn-cancel').addEventListener('click', () => {
    closeModal('sms-modal');
    tempSignupPhone = null;
    showToast('Cadastro cancelado pelo usuário.', 'info');
});

document.getElementById('sms-btn-verify').addEventListener('click', async () => {
    let enteredCode = '';
    smsDigits.forEach(input => enteredCode += input.value);

    if (enteredCode.length < 4) {
        showToast('Por favor, insira o código de 4 dígitos enviado por SMS.', 'error');
        return;
    }

    try {
        await api('/api/auth/signup/verify', {
            method: 'POST',
            body: JSON.stringify({ phone: tempSignupPhone, code: enteredCode })
        });

        showToast('Cadastro realizado com sucesso! Faça seu login para acessar.');
        closeModal('sms-modal');
        tempSignupPhone = null;
        document.getElementById('signup-form').reset();
        showScreen('login-screen');
    } catch (err) {
        showToast(err.message, 'error');
        smsDigits.forEach(input => input.value = '');
        smsDigits[0].focus();
    }
});

document.getElementById('go-to-signup').addEventListener('click', (e) => {
    e.preventDefault();
    showScreen('signup-screen');
});

document.getElementById('go-to-login').addEventListener('click', (e) => {
    e.preventDefault();
    showScreen('login-screen');
});

function logout() {
    currentUser = null;
    authToken = null;
    localStorage.removeItem('amies_token');
    showScreen('login-screen');
    showToast('Você saiu da sua conta.');
}
document.getElementById('client-logout').addEventListener('click', logout);
document.getElementById('admin-logout').addEventListener('click', logout);

// ==========================================================================
// 5. PAINEL DO CLIENTE
// ==========================================================================

async function renderClientDashboard() {
    let client;
    try {
        client = await api('/api/client/me');
    } catch (err) {
        showToast(err.message, 'error');
        logout();
        return;
    }
    currentUser = client;

    document.getElementById('client-display-name').textContent = `Olá, ${client.name}`;
    document.getElementById('client-cashback').textContent = formatCurrency(client.cashback);
    document.getElementById('client-total-sessions').textContent = client.history.length;
    document.getElementById('client-points-badge').textContent = `${client.points} / 10 Pontos`;

    const dotsContainer = document.getElementById('loyalty-dots-container');
    dotsContainer.innerHTML = '';
    const clientPoints = client.points || 0;

    for (let i = 1; i <= 10; i++) {
        const dot = document.createElement('div');
        dot.className = 'loyalty-dot';
        if (i <= clientPoints) {
            dot.classList.add('filled');
        } else {
            dot.textContent = i;
        }
        dotsContainer.appendChild(dot);
    }

    const progressPercent = (clientPoints / 10) * 100;
    document.getElementById('loyalty-progress-bar').style.width = `${progressPercent}%`;

    const progressText = document.getElementById('loyalty-progress-text');
    if (clientPoints >= 10) {
        progressText.innerHTML = '✨ <strong>Parabéns!</strong> Seu Cartão está completo. Resgate seu bônus no seu próximo procedimento!';
    } else {
        progressText.textContent = `Faltam ${10 - clientPoints} ponto(s) para seu bônus!`;
    }

    const tbody = document.getElementById('client-history-tbody');
    tbody.innerHTML = '';

    if (client.history.length === 0) {
        tbody.innerHTML = `<tr><td colspan="5" class="empty-state">Nenhum procedimento registrado ainda.</td></tr>`;
    } else {
        const sortedHistory = [...client.history].reverse();
        sortedHistory.forEach(session => {
            const tr = document.createElement('tr');
            tr.innerHTML = `
                <td>${formatDateDisplay(session.date)}</td>
                <td><strong>${escapeHtml(session.procedure)}</strong></td>
                <td>${formatCurrency(session.value)}</td>
                <td><span style="color:var(--success); font-weight:600;">+ ${formatCurrency(session.cashback)}</span></td>
                <td><span class="badge" style="background-color: var(--accent-light); color: var(--text-primary); font-size:11px;">${escapeHtml(session.textPoints) || '-'}</span></td>
            `;
            tbody.appendChild(tr);
        });
    }
}

// ==========================================================================
// 6. PAINEL ADMINISTRATIVO
// ==========================================================================

async function renderAdminDashboard() {
    const searchRaw = document.getElementById('admin-search-client').value.toLowerCase().trim();
    let data;
    try {
        data = await api(`/api/admin/clients?search=${encodeURIComponent(searchRaw)}`);
    } catch (err) {
        showToast(err.message, 'error');
        return;
    }

    document.getElementById('admin-stat-clients').textContent = data.stats.totalClients;
    document.getElementById('admin-stat-points').textContent = data.stats.totalPoints;
    document.getElementById('admin-stat-cashback').textContent = formatCurrency(data.stats.totalCashback);

    const tbody = document.getElementById('admin-clients-tbody');
    tbody.innerHTML = '';

    if (data.clients.length === 0) {
        tbody.innerHTML = `<tr><td colspan="5" class="empty-state">Nenhum cliente correspondente encontrado.</td></tr>`;
    } else {
        data.clients.forEach(client => {
            const tr = document.createElement('tr');
            const pointsDisplay = client.points >= 10
                ? `<span class="badge" style="background-color: var(--success); color:#fff;">Completo (${client.points}/10)</span>`
                : `<span class="badge" style="background-color: var(--accent-light); color: var(--text-primary);">${client.points}/10</span>`;

            tr.innerHTML = `
                <td><strong>${escapeHtml(client.name)}</strong></td>
                <td>${formatPhone(client.phone)}</td>
                <td>${pointsDisplay}</td>
                <td><strong style="color:var(--text-primary);">${formatCurrency(client.cashback)}</strong></td>
                <td class="text-right">
                    <div class="action-buttons-group">
                        <button class="btn-icon btn-launch" data-id="${client.id}" title="Lançar Sessão/Cashback">✨</button>
                        <button class="btn-icon btn-edit" data-id="${client.id}" title="Editar Dados">✏️</button>
                        <button class="btn-icon delete btn-delete" data-id="${client.id}" title="Excluir Cliente">🗑️</button>
                    </div>
                </td>
            `;
            tbody.appendChild(tr);
        });
        attachAdminTableEvents();
    }
}

document.getElementById('admin-search-client').addEventListener('input', renderAdminDashboard);

function attachAdminTableEvents() {
    document.querySelectorAll('.btn-launch').forEach(btn => {
        btn.addEventListener('click', (e) => openLaunchModal(e.currentTarget.getAttribute('data-id')));
    });
    document.querySelectorAll('.btn-edit').forEach(btn => {
        btn.addEventListener('click', (e) => openEditModal(e.currentTarget.getAttribute('data-id')));
    });
    document.querySelectorAll('.btn-delete').forEach(btn => {
        btn.addEventListener('click', (e) => deleteClient(e.currentTarget.getAttribute('data-id')));
    });
}

let clientsCache = [];

async function deleteClient(clientId) {
    const confirmDelete = confirm('Deseja realmente EXCLUIR o cadastro desta cliente?\nEsta ação apagará todo o histórico de pontos e cashback permanentemente.');
    if (!confirmDelete) return;

    try {
        await api(`/api/admin/clients/${clientId}`, { method: 'DELETE' });
        showToast('Cliente excluída com sucesso!', 'success');
        renderAdminDashboard();
    } catch (err) {
        showToast(err.message, 'error');
    }
}

// ==========================================================================
// 7. GERENCIAMENTO DE MODAIS DO ADMINISTRADOR
// ==========================================================================

function openModal(modalId) {
    document.getElementById(modalId).classList.remove('hidden');
}

function closeModal(modalId) {
    document.getElementById(modalId).classList.add('hidden');
}

document.querySelectorAll('.modal-close-x, .modal-close-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
        const overlay = e.target.closest('.modal-overlay');
        if (overlay) overlay.classList.add('hidden');
    });
});

document.querySelectorAll('.modal-overlay').forEach(overlay => {
    overlay.addEventListener('click', (e) => {
        if (e.target === overlay) overlay.classList.add('hidden');
    });
});

document.getElementById('btn-add-client').addEventListener('click', () => {
    document.getElementById('add-client-form').reset();
    openModal('add-client-modal');
});

document.getElementById('add-client-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = document.getElementById('new-client-name').value.trim();
    const phone = document.getElementById('new-client-phone').value;
    const password = document.getElementById('new-client-password').value;

    try {
        await api('/api/admin/clients', {
            method: 'POST',
            body: JSON.stringify({ name, phone, password })
        });
        showToast(`Cliente ${name} cadastrada com sucesso!`);
        closeModal('add-client-modal');
        renderAdminDashboard();
    } catch (err) {
        showToast(err.message, 'error');
    }
});

async function openEditModal(clientId) {
    let data;
    try {
        data = await api(`/api/admin/clients?search=`);
    } catch (err) {
        showToast(err.message, 'error');
        return;
    }
    const client = data.clients.find(c => c.id === clientId);
    if (!client) return;

    document.getElementById('edit-client-id').value = client.id;
    document.getElementById('edit-name').value = client.name;
    document.getElementById('edit-phone').value = formatPhone(client.phone);
    document.getElementById('edit-points').value = client.points || 0;
    document.getElementById('edit-cashback').value = client.cashback.toFixed(2);

    openModal('edit-modal');
}

document.getElementById('edit-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const clientId = document.getElementById('edit-client-id').value;
    const name = document.getElementById('edit-name').value.trim();
    const phone = cleanPhone(document.getElementById('edit-phone').value);
    const points = parseInt(document.getElementById('edit-points').value, 10);
    const cashback = parseFloat(document.getElementById('edit-cashback').value);

    try {
        await api(`/api/admin/clients/${clientId}`, {
            method: 'PUT',
            body: JSON.stringify({ name, phone, points, cashback })
        });
        showToast('Cadastro de cliente atualizado!');
        closeModal('edit-modal');
        renderAdminDashboard();
    } catch (err) {
        showToast(err.message, 'error');
    }
});

document.getElementById('launch-procedure').addEventListener('change', (e) => {
    const customGroup = document.getElementById('custom-procedure-group');
    if (e.target.value === 'Outro Procedimento') {
        customGroup.classList.remove('hidden');
        document.getElementById('launch-custom-procedure').setAttribute('required', 'true');
    } else {
        customGroup.classList.add('hidden');
        document.getElementById('launch-custom-procedure').removeAttribute('required');
    }
});

async function openLaunchModal(clientId) {
    let data;
    try {
        data = await api(`/api/admin/clients?search=`);
    } catch (err) {
        showToast(err.message, 'error');
        return;
    }
    const client = data.clients.find(c => c.id === clientId);
    if (!client) return;

    document.getElementById('launch-form').reset();
    document.getElementById('custom-procedure-group').classList.add('hidden');
    document.getElementById('launch-custom-procedure').removeAttribute('required');

    document.getElementById('launch-client-id').value = client.id;
    document.getElementById('launch-client-name').textContent = client.name;

    const redeemContainer = document.getElementById('launch-redeem-container');
    if ((client.points || 0) >= 10) {
        redeemContainer.classList.remove('hidden');
    } else {
        redeemContainer.classList.add('hidden');
    }

    openModal('launch-modal');
}

document.getElementById('launch-form').addEventListener('submit', async (e) => {
    e.preventDefault();

    const clientId = document.getElementById('launch-client-id').value;
    const procedureSelect = document.getElementById('launch-procedure').value;
    const customProcedure = document.getElementById('launch-custom-procedure').value.trim();
    const value = document.getElementById('launch-value').value;
    const addPoint = document.getElementById('launch-add-point').checked;
    const redeemBonus = document.getElementById('launch-redeem-bonus').checked;
    const ratioInput = document.querySelector('input[name="cashback-ratio"]:checked');
    const cashbackRatio = ratioInput.value;

    const procedure = procedureSelect === 'Outro Procedimento' ? customProcedure : procedureSelect;

    try {
        const result = await api(`/api/admin/clients/${clientId}/launch`, {
            method: 'POST',
            body: JSON.stringify({ procedure, value, cashbackRatio, addPoint, redeemBonus })
        });
        showToast(`Procedimento lançado para ${result.clientName}! Cashback de ${formatCurrency(result.cashbackEarned)} adicionado.`);
        closeModal('launch-modal');
        renderAdminDashboard();
    } catch (err) {
        showToast(err.message, 'error');
    }
});

// ==========================================================================
// 8. INICIALIZAÇÃO
// ==========================================================================

applyPhoneMask(document.getElementById('login-phone'));
applyPhoneMask(document.getElementById('signup-phone'));
applyPhoneMask(document.getElementById('edit-phone'));
applyPhoneMask(document.getElementById('new-client-phone'));

document.addEventListener('DOMContentLoaded', async () => {
    if (!authToken) {
        showScreen('login-screen');
        return;
    }
    try {
        const payload = JSON.parse(atob(authToken.split('.')[1]));
        if (payload.role === 'master') {
            await renderAdminDashboard();
            showScreen('admin-screen');
        } else {
            await renderClientDashboard();
            showScreen('client-screen');
        }
    } catch {
        logout();
    }
});

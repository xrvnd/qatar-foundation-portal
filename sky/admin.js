const captchas = { login:'', signup:'', forgot:'' };
function generateCaptcha(type) {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
    let code = '';
    for (let i = 0; i < 5; i++) code += chars.charAt(Math.floor(Math.random() * chars.length));
    captchas[type] = code;
    document.getElementById(type + 'CaptchaText').textContent = code;
}
generateCaptcha('login');
generateCaptcha('signup');
generateCaptcha('forgot');

/** Same-origin API calls; session cookie sent with credentials */
const API_ROOT = '';

async function apiJson(path, { method = 'GET', body = undefined } = {}) {
    const opts = {
        method,
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' }
    };
    if (body !== undefined) opts.body = JSON.stringify(body);
    const res = await fetch(API_ROOT + path, opts);
    let data = {};
    const text = await res.text();
    if (text) {
        try {
            data = JSON.parse(text);
        } catch (_) {
            data = { error: text };
        }
    }
    return { res, data };
}

const SELECT_CATEGORY_TO_API = {
    technology: 'Technology',
    business: 'Business',
    design: 'Design',
    marketing: 'Marketing',
    data: 'Data Science',
    other: 'Other'
};
const API_CATEGORY_TO_SELECT = Object.fromEntries(
    Object.entries(SELECT_CATEGORY_TO_API).map(([k, v]) => [v, k])
);

let editingOpportunityId = null;

// ===== PAGE NAVIGATION =====
function showPage(pageId) {
    document.querySelectorAll('.form-page').forEach(p => p.classList.remove('active'));
    setTimeout(() => document.getElementById(pageId).classList.add('active'), 50);
    document.querySelectorAll('.error-msg').forEach(e => e.classList.remove('show'));
    document.querySelectorAll('input').forEach(i => i.classList.remove('error'));
}

function togglePass(inputId, btn) {
    const input = document.getElementById(inputId);
    const isPass = input.type === 'password';
    input.type = isPass ? 'text' : 'password';
    btn.innerHTML = isPass
        ? '<svg viewBox="0 0 24 24"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>'
        : '<svg viewBox="0 0 24 24"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>';
}

// ===== HELPERS =====
function showError(id, msg) {
    const el = document.getElementById(id);
    if (msg) el.querySelector('span').textContent = msg;
    el.classList.add('show');
}
function clearAllErrors(formId) {
    document.querySelectorAll('#' + formId + ' .error-msg').forEach(e => e.classList.remove('show'));
    document.querySelectorAll('#' + formId + ' input').forEach(i => i.classList.remove('error'));
}
function shakeForm(formId) {
    const form = document.getElementById(formId);
    form.classList.add('shake');
    setTimeout(() => form.classList.remove('shake'), 400);
}
function isValidEmail(email) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email); }
function showToast(msg) {
    document.getElementById('toastMsg').textContent = msg;
    document.getElementById('toast').classList.add('show');
    setTimeout(() => document.getElementById('toast').classList.remove('show'), 3000);
}

function checkStrength(val) {
    let score = 0;
    if (val.length >= 8) score++;
    if (/[A-Z]/.test(val)) score++;
    if (/[0-9]/.test(val)) score++;
    if (/[^A-Za-z0-9]/.test(val)) score++;
    const labels = ['','Weak','Medium','Strong','Very Strong'];
    const classes = ['','weak','medium','strong','very-strong'];
    for (let i = 1; i <= 4; i++) {
        const bar = document.getElementById('str' + i);
        bar.className = 'strength-bar';
        if (i <= score) bar.classList.add(classes[score]);
    }
    document.getElementById('strengthLabel').textContent = val.length > 0 ? labels[score] : '';
}

// ===== SHOW DASHBOARD =====
function showDashboard(admin) {
    document.getElementById('authWrapper').style.display = 'none';
    document.getElementById('dashboardWrapper').classList.add('active');
    document.body.style.alignItems = 'stretch';

    const email = admin && admin.email ? admin.email : '';
    const fullName = admin && admin.full_name ? String(admin.full_name).trim() : '';
    let displayName = fullName;
    if (!displayName && email) {
        const local = email.split('@')[0];
        displayName = local.charAt(0).toUpperCase() + local.slice(1);
    }
    if (!displayName) displayName = 'Admin';

    document.getElementById('dashName').textContent = displayName;
    const parts = displayName.split(/\s+/).filter(Boolean);
    let initials = parts.map(function (w) { return w[0]; }).join('').substring(0, 2).toUpperCase();
    if (!initials) initials = displayName.substring(0, 2).toUpperCase();
    document.getElementById('dashAvatar').textContent = initials;

    if (window.innerWidth <= 768) {
        document.getElementById('menuToggle').style.display = 'flex';
    }

    loadOpportunities();
}

async function handleLogout() {
    try {
        await apiJson('/api/auth/logout', { method: 'POST' });
    } catch (_) {}
    document.getElementById('dashboardWrapper').classList.remove('active');
    document.getElementById('authWrapper').style.display = 'flex';
    document.body.style.alignItems = '';
    showToast('Signed out successfully');
    showPage('loginPage');
}

// ===== NAV ITEMS =====
document.querySelectorAll('.nav-item[data-page]').forEach(item => {
    item.addEventListener('click', function() {
        const page = this.getAttribute('data-page');
        document.querySelectorAll('.nav-item').forEach(i => i.classList.remove('active'));
        this.classList.add('active');
        
        // Hide all sections
        document.querySelectorAll('.dash-section').forEach(s => s.classList.remove('active'));
        
        // Show selected section
        if (page === 'dashboard') {
            document.getElementById('dashboardSection').classList.add('active');
            document.getElementById('pageTitle').textContent = 'Dashboard';
        } else if (page === 'learner') {
            document.getElementById('learnerSection').classList.add('active');
            document.getElementById('pageTitle').textContent = 'Learner Management';
        } else if (page === 'verifier') {
            document.getElementById('verifierSection').classList.add('active');
            document.getElementById('pageTitle').textContent = 'Verifier Management';
        } else if (page === 'collaborator') {
            document.getElementById('collaboratorSection').classList.add('active');
            document.getElementById('pageTitle').textContent = 'Collaborator Management';
        } else if (page === 'opportunity') {
            document.getElementById('opportunitySection').classList.add('active');
            document.getElementById('pageTitle').textContent = 'Opportunity Management';
            loadOpportunities();
        } else if (page === 'reports') {
            document.getElementById('reportsSection').classList.add('active');
            document.getElementById('pageTitle').textContent = 'Reports and Analytics';
        }
    });
});

// ===== TABS =====
function changeChartPeriod(period) {
    // Update active tab
    document.querySelectorAll('.tabs .tab-btn').forEach(btn => {
        btn.classList.remove('active');
        if (btn.textContent.toLowerCase() === period) {
            btn.classList.add('active');
        }
    });

    // Chart data for different periods
    const chartData = {
        daily: 'M0,120 Q50,110 100,90 T200,70 T300,50 T400,40',
        weekly: 'M0,110 Q50,95 100,85 T200,65 T300,45 T400,35',
        monthly: 'M0,100 Q50,85 100,75 T200,55 T300,40 T400,30',
        quarterly: 'M0,90 Q50,75 100,65 T200,50 T300,35 T400,25',
        yearly: 'M0,80 Q50,65 100,55 T200,40 T300,30 T400,20'
    };

    const linePath = document.getElementById('linePath');
    const lineArea = document.getElementById('lineArea');
    
    const path = chartData[period];
    linePath.setAttribute('d', path);
    lineArea.setAttribute('d', path + ' L400,150 L0,150 Z');
}

// ===== NOTIFICATIONS =====
function toggleNotifications() {
    const dropdown = document.getElementById('notificationDropdown');
    dropdown.classList.toggle('active');
}

function markAllRead() {
    document.querySelectorAll('.notif-item.unread').forEach(item => {
        item.classList.remove('unread');
    });
    showToast('All notifications marked as read');
}

// Close notification dropdown when clicking outside
document.addEventListener('click', function(e) {
    const dropdown = document.getElementById('notificationDropdown');
    const btn = document.getElementById('notifBtn');
    if (!dropdown.contains(e.target) && !btn.contains(e.target)) {
        dropdown.classList.remove('active');
    }
});

// ===== THEME TOGGLE =====
function toggleTheme() {
    const html = document.documentElement;
    const currentTheme = html.getAttribute('data-theme');
    const newTheme = currentTheme === 'dark' ? 'light' : 'dark';
    html.setAttribute('data-theme', newTheme);
    
    // Update icon
    const icon = document.getElementById('themeIcon');
    if (newTheme === 'dark') {
        icon.innerHTML = '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>';
    } else {
        icon.innerHTML = '<circle cx="12" cy="12" r="5"/><path d="M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42"/>';
    }
}

// ===== SEARCH =====
function openSearch() {
    document.getElementById('searchContainer').classList.add('active');
    document.getElementById('searchInput').focus();
}

function closeSearch() {
    document.getElementById('searchContainer').classList.remove('active');
}

// Close search on Escape key
document.addEventListener('keydown', function(e) {
    if (e.key === 'Escape') {
        closeSearch();
        closeCourseModal();
        closeOpportunityModal();
        closeOpportunityDetailsModal();
        closeCollaboratorCoursesModal();
        closeQuickAddModal();
        closeBulkUploadModal();
        closeQuickAddVerifierModal();
        closeBulkUploadVerifierModal();
        closeVerifierDetailsModal();
    }
});

// Close search when clicking outside
document.getElementById('searchContainer').addEventListener('click', function(e) {
    if (e.target === this) {
        closeSearch();
    }
});

// ===== COURSE MODAL =====
function openCourseDetails(courseName, stats) {
    document.getElementById('modalCourseTitle').textContent = courseName;
    document.getElementById('modalEnrolled').textContent = stats.enrolled;
    document.getElementById('modalCompleted').textContent = stats.completed;
    document.getElementById('modalInProgress').textContent = stats.inProgress;
    document.getElementById('modalHalfDone').textContent = stats.halfDone;
    document.getElementById('courseModal').classList.add('active');
}

function closeCourseModal() {
    document.getElementById('courseModal').classList.remove('active');
}

// Close modal when clicking outside
document.getElementById('courseModal').addEventListener('click', function(e) {
    if (e.target === this) {
        closeCourseModal();
    }
});

// ===== OPPORTUNITY DETAILS MODAL =====
function openOpportunityDetails(title, details) {
    document.getElementById('opportunityDetailTitle').textContent = title;
    document.getElementById('opportunityDetailDuration').textContent = details.duration;
    document.getElementById('opportunityDetailStartDate').textContent = details.startDate;
    document.getElementById('opportunityDetailApplicants').textContent = details.applicants;
    document.getElementById('opportunityDetailDescription').textContent = details.description;
    document.getElementById('opportunityDetailFuture').textContent = details.futureOpportunities;
    document.getElementById('opportunityDetailPrereqs').textContent = details.prerequisites;
    
    const skillsContainer = document.getElementById('opportunityDetailSkills');
    skillsContainer.innerHTML = '';
    details.skills.forEach(skill => {
        const tag = document.createElement('span');
        tag.className = 'skill-tag';
        tag.textContent = skill;
        skillsContainer.appendChild(tag);
    });
    
    document.getElementById('opportunityDetailsModal').classList.add('active');
}

function closeOpportunityDetailsModal() {
    document.getElementById('opportunityDetailsModal').classList.remove('active');
}

function applyToOpportunity() {
    showToast('Application submitted successfully!');
    closeOpportunityDetailsModal();
}

document.getElementById('opportunityDetailsModal').addEventListener('click', function(e) {
    if (e.target === this) {
        closeOpportunityDetailsModal();
    }
});

// ===== COLLABORATOR COURSES MODAL =====
function openCollaboratorCourses(name, role) {
    document.getElementById('collaboratorName').textContent = name + "'s Submitted Courses";
    document.getElementById('collaboratorRole').textContent = 'Role: ' + role;
    document.getElementById('collaboratorCoursesModal').classList.add('active');
}

function closeCollaboratorCoursesModal() {
    document.getElementById('collaboratorCoursesModal').classList.remove('active');
}

function approveCourse(courseName) {
    showToast(courseName + ' has been approved!');
    // In a real app, you would update the course status here
}

function rejectCourse(courseName) {
    showToast(courseName + ' has been rejected.');
    // In a real app, you would update the course status here
}

function viewCourseDetails(courseName) {
    showToast('Viewing details for ' + courseName);
    // In a real app, you would open a detailed course modal
}

document.getElementById('collaboratorCoursesModal').addEventListener('click', function(e) {
    if (e.target === this) {
        closeCollaboratorCoursesModal();
    }
});

// ===== OPPORTUNITIES (API) =====
async function loadOpportunities() {
    const grid = document.querySelector('.opportunities-grid');
    if (!grid) return;

    const { res, data } = await apiJson('/api/opportunities');
    if (res.status === 401) {
        showToast('Session expired. Please sign in again.');
        document.getElementById('dashboardWrapper').classList.remove('active');
        document.getElementById('authWrapper').style.display = 'flex';
        showPage('loginPage');
        return;
    }
    if (!res.ok) {
        showToast((data && data.error) ? data.error : 'Could not load opportunities.');
        return;
    }

    grid.innerHTML = '';
    if (!Array.isArray(data) || data.length === 0) {
        const empty = document.createElement('p');
        empty.className = 'opportunity-description';
        empty.style.cssText = 'grid-column:1/-1;text-align:center;padding:24px;';
        empty.textContent = 'No opportunities yet. Click "Add New Opportunity" to create one.';
        grid.appendChild(empty);
        return;
    }

    data.forEach(function (opp) {
        grid.appendChild(buildOpportunityCard(opp));
    });
}

function buildOpportunityCard(opp) {
    const skills = Array.isArray(opp.skills_to_gain) ? opp.skills_to_gain : [];
    const applicantsNum = opp.max_applicants != null ? opp.max_applicants : 0;
    const applicantsLabel = applicantsNum + ' applicants';

    const card = document.createElement('div');
    card.className = 'opportunity-card';
    card.dataset.opportunityId = String(opp.id);

    const headerHtml = `
                <div class="opportunity-card-header">
                    <h5>${escapeHtml(opp.name)}</h5>
                    <div class="opportunity-meta">
                        <span><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>${escapeHtml(opp.duration)}</span>
                        <span><svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>${escapeHtml(opp.start_date)}</span>
                    </div>
                </div>
                <p class="opportunity-description">${escapeHtml(opp.description)}</p>
            `;

    const skillsHtml = `<div class="opportunity-skills"><div class="opportunity-skills-label">Skills You'll Gain</div><div class="skills-tags">
                ${skills.map(function (s) { return '<span class="skill-tag">' + escapeHtml(s) + '</span>'; }).join('')}
            </div></div>`;

    const footerHtml = `
                <div class="opportunity-footer">
                    <span class="applicants-count">${escapeHtml(applicantsLabel)}</span>
                    <div style="display:flex;gap:8px;flex-wrap:wrap;">
                        <button type="button" class="view-course-btn js-opp-view" style="width: auto; padding: 8px 16px;">View Details</button>
                        <button type="button" class="view-course-btn js-opp-edit" style="width: auto; padding: 8px 16px;">Edit</button>
                        <button type="button" class="view-course-btn js-opp-delete" style="width: auto; padding: 8px 16px;">Delete</button>
                    </div>
                </div>
            `;

    card.innerHTML = headerHtml + skillsHtml + footerHtml;

    card.querySelector('.js-opp-view').addEventListener('click', function () {
        openOpportunityDetails(opp.name, {
            duration: opp.duration,
            startDate: opp.start_date,
            description: opp.description,
            skills: skills,
            applicants: applicantsNum,
            futureOpportunities: opp.future_opportunities,
            prerequisites: ''
        });
    });
    card.querySelector('.js-opp-edit').addEventListener('click', function () {
        openOpportunityModalForEdit(opp);
    });
    card.querySelector('.js-opp-delete').addEventListener('click', function () {
        deleteOpportunityById(opp.id, opp.name);
    });

    return card;
}

function deleteOpportunityById(id, name) {
    if (!window.confirm('Delete opportunity "' + name + '"? This cannot be undone.')) return;
    apiJson('/api/opportunities/' + id, { method: 'DELETE' }).then(function (result) {
        const res = result.res;
        const data = result.data;
        if (res.status === 200) {
            showToast('Opportunity deleted.');
            loadOpportunities();
        } else if (res.status === 403) {
            showToast((data && data.error) ? data.error : 'Forbidden.');
        } else if (res.status === 404) {
            showToast((data && data.error) ? data.error : 'Not found.');
        } else {
            showToast((data && data.error) ? data.error : 'Delete failed.');
        }
    }).catch(function () {
        showToast('Delete failed.');
    });
}

function openOpportunityModalForEdit(opp) {
    editingOpportunityId = opp.id;
    const mh = document.querySelector('#opportunityModal .modal-header h3');
    if (mh) mh.textContent = 'Edit Opportunity';
    const submitBtn = document.querySelector('#opportunityForm button[type="submit"]');
    if (submitBtn) submitBtn.textContent = 'Save Changes';

    document.getElementById('oppName').value = opp.name;
    document.getElementById('oppDuration').value = opp.duration;
    document.getElementById('oppStartDate').value = opp.start_date;
    document.getElementById('oppDescription').value = opp.description;
    document.getElementById('oppSkills').value = Array.isArray(opp.skills_to_gain) ? opp.skills_to_gain.join(', ') : '';
    document.getElementById('oppCategory').value = API_CATEGORY_TO_SELECT[opp.category] || '';
    document.getElementById('oppFuture').value = opp.future_opportunities;
    document.getElementById('oppMaxApplicants').value = opp.max_applicants != null ? String(opp.max_applicants) : '';

    document.getElementById('opportunityModal').classList.add('active');
}

// ===== OPPORTUNITY MODAL =====
function openOpportunityModal() {
    editingOpportunityId = null;
    const mh = document.querySelector('#opportunityModal .modal-header h3');
    if (mh) mh.textContent = 'Add New Opportunity';
    const submitBtn = document.querySelector('#opportunityForm button[type="submit"]');
    if (submitBtn) submitBtn.textContent = 'Create Opportunity';
    document.getElementById('opportunityForm').reset();
    document.getElementById('opportunityModal').classList.add('active');
}

function closeOpportunityModal() {
    document.getElementById('opportunityModal').classList.remove('active');
}

// Close modal when clicking outside
document.getElementById('opportunityModal').addEventListener('click', function(e) {
    if (e.target === this) {
        closeOpportunityModal();
    }
});

function escapeHtml(str) {
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

// Handle opportunity form submission (create via POST or update via PUT)
document.getElementById('opportunityForm').addEventListener('submit', function (e) {
    e.preventDefault();

    const name = document.getElementById('oppName').value.trim();
    const duration = document.getElementById('oppDuration').value.trim();
    const startDate = document.getElementById('oppStartDate').value;
    const description = document.getElementById('oppDescription').value.trim();
    const skillsRaw = document.getElementById('oppSkills').value.trim();
    const categorySel = document.getElementById('oppCategory').value;
    const futureOpportunities = document.getElementById('oppFuture').value.trim();
    const maxApplicantsRaw = document.getElementById('oppMaxApplicants').value.trim();

    if (!name || !duration || !startDate || !description || !skillsRaw || !categorySel || !futureOpportunities) {
        showToast('Please fill all required fields');
        return;
    }

    const categoryApi = SELECT_CATEGORY_TO_API[categorySel];
    if (!categoryApi) {
        showToast('Please select a valid category');
        return;
    }

    const payload = {
        name: name,
        duration: duration,
        start_date: startDate,
        description: description,
        skills_to_gain: skillsRaw.split(',').map(function (s) { return s.trim(); }).filter(Boolean),
        category: categoryApi,
        future_opportunities: futureOpportunities
    };
    if (maxApplicantsRaw !== '') {
        payload.max_applicants = parseInt(maxApplicantsRaw, 10);
        if (isNaN(payload.max_applicants) || payload.max_applicants < 0) {
            showToast('Maximum applicants must be a valid non-negative number');
            return;
        }
    }

    const isEdit = editingOpportunityId != null;
    const url = isEdit ? '/api/opportunities/' + editingOpportunityId : '/api/opportunities';
    const method = isEdit ? 'PUT' : 'POST';

    apiJson(url, { method: method, body: payload }).then(function (result) {
        const res = result.res;
        const data = result.data;
        if (res.status === 200 || res.status === 201) {
            showToast(isEdit ? 'Opportunity updated.' : 'Opportunity created successfully!');
            closeOpportunityModal();
            editingOpportunityId = null;
            document.getElementById('opportunityForm').reset();
            loadOpportunities();
        } else if (res.status === 400 && data.errors) {
            const first = Object.values(data.errors)[0];
            showToast(first || 'Validation failed.');
        } else if (res.status === 401) {
            showToast('Please sign in again.');
        } else if (res.status === 403) {
            showToast((data && data.error) ? data.error : 'Forbidden.');
        } else if (res.status === 404) {
            showToast((data && data.error) ? data.error : 'Not found.');
        } else {
            showToast((data && data.error) ? data.error : 'Save failed.');
        }
    }).catch(function () {
        showToast('Network error.');
    });
});

// ===== QUICK ADD STUDENT MODAL =====
function openQuickAddModal() {
    document.getElementById('quickAddModal').classList.add('active');
}

function closeQuickAddModal() {
    document.getElementById('quickAddModal').classList.remove('active');
}

document.getElementById('quickAddModal').addEventListener('click', function(e) {
    if (e.target === this) {
        closeQuickAddModal();
    }
});

document.getElementById('quickAddForm').addEventListener('submit', function(e) {
    e.preventDefault();
    showToast('Student added successfully! Email invitation sent.');
    closeQuickAddModal();
    this.reset();
});

// ===== BULK UPLOAD MODAL =====
function openBulkUploadModal() {
    document.getElementById('bulkUploadModal').classList.add('active');
}

function closeBulkUploadModal() {
    document.getElementById('bulkUploadModal').classList.remove('active');
}

document.getElementById('bulkUploadModal').addEventListener('click', function(e) {
    if (e.target === this) {
        closeBulkUploadModal();
    }
});

document.getElementById('bulkUploadForm').addEventListener('submit', function(e) {
    e.preventDefault();
    const fileInput = document.getElementById('csvFileInput');
    if (fileInput.files.length === 0) {
        showToast('Please select a CSV file');
        return;
    }
    showToast('Students uploaded successfully! Email invitations sent.');
    closeBulkUploadModal();
    this.reset();
    document.getElementById('fileName').textContent = '';
});

function handleFileSelect(event) {
    const file = event.target.files[0];
    if (file) {
        document.getElementById('fileName').textContent = '✓ Selected: ' + file.name;
    }
}

function downloadSampleCSV() {
    const csvContent = 'First Name,Last Name,Email\nJohn,Doe,john.doe@example.com\nJane,Smith,jane.smith@example.com';
    const blob = new Blob([csvContent], { type: 'text/csv' });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'sample_students.csv';
    a.click();
    window.URL.revokeObjectURL(url);
}

// ===== QUICK ADD VERIFIER MODAL =====
function openQuickAddVerifierModal() {
    document.getElementById('quickAddVerifierModal').classList.add('active');
}

function closeQuickAddVerifierModal() {
    document.getElementById('quickAddVerifierModal').classList.remove('active');
}

document.getElementById('quickAddVerifierModal').addEventListener('click', function(e) {
    if (e.target === this) {
        closeQuickAddVerifierModal();
    }
});

document.getElementById('quickAddVerifierForm').addEventListener('submit', function(e) {
    e.preventDefault();
    showToast('Verifier added successfully! Email invitation sent.');
    closeQuickAddVerifierModal();
    this.reset();
});

// ===== BULK UPLOAD VERIFIER MODAL =====
function openBulkUploadVerifierModal() {
    document.getElementById('bulkUploadVerifierModal').classList.add('active');
}

function closeBulkUploadVerifierModal() {
    document.getElementById('bulkUploadVerifierModal').classList.remove('active');
}

document.getElementById('bulkUploadVerifierModal').addEventListener('click', function(e) {
    if (e.target === this) {
        closeBulkUploadVerifierModal();
    }
});

document.getElementById('bulkUploadVerifierForm').addEventListener('submit', function(e) {
    e.preventDefault();
    const fileInput = document.getElementById('csvVerifierFileInput');
    if (fileInput.files.length === 0) {
        showToast('Please select a CSV file');
        return;
    }
    showToast('Verifiers uploaded successfully! Email invitations sent.');
    closeBulkUploadVerifierModal();
    this.reset();
    document.getElementById('verifierFileName').textContent = '';
});

function handleVerifierFileSelect(event) {
    const file = event.target.files[0];
    if (file) {
        document.getElementById('verifierFileName').textContent = '✓ Selected: ' + file.name;
    }
}

function downloadSampleVerifierCSV() {
    const csvContent = 'First Name,Last Name,Email,Subject\nDr. John,Doe,john.doe@qf.edu.qa,Mathematics\nProf. Jane,Smith,jane.smith@qf.edu.qa,Physics';
    const blob = new Blob([csvContent], { type: 'text/csv' });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'sample_verifiers.csv';
    a.click();
    window.URL.revokeObjectURL(url);
}

// ===== VERIFIER DETAILS MODAL =====
function openVerifierDetails(name, stats) {
    document.getElementById('verifierName').textContent = name;
    document.getElementById('verifierTotalStudents').textContent = stats.totalStudents;
    document.getElementById('verifierCertified').textContent = stats.certified;
    document.getElementById('verifierInProgress').textContent = stats.inProgress;
    
    // Populate subjects
    const container = document.getElementById('subjectsContainer');
    container.innerHTML = '';
    stats.subjects.forEach(subject => {
        const div = document.createElement('div');
        div.className = 'subject-item';
        div.innerHTML = `
            <span class="subject-name">${subject.name}</span>
            <span class="subject-students">${subject.students} students</span>
        `;
        container.appendChild(div);
    });
    
    document.getElementById('verifierDetailsModal').classList.add('active');
}

function closeVerifierDetailsModal() {
    document.getElementById('verifierDetailsModal').classList.remove('active');
}

document.getElementById('verifierDetailsModal').addEventListener('click', function(e) {
    if (e.target === this) {
        closeVerifierDetailsModal();
    }
});

// ===== STUDENT FILTERS =====
function filterStudents() {
    const statusFilter = document.getElementById('statusFilter').value;
    const dateFrom = document.getElementById('dateFrom').value;
    const dateTo = document.getElementById('dateTo').value;
    
    const rows = document.querySelectorAll('#studentsTableBody tr');
    
    rows.forEach(row => {
        const rowStatus = row.getAttribute('data-status');
        let showRow = true;
        
        // Status filter
        if (statusFilter !== 'all' && rowStatus !== statusFilter) {
            showRow = false;
        }
        
        // Date filters would be implemented here with actual date data
        
        row.style.display = showRow ? '' : 'none';
    });
}

// ===== VERIFIER FILTERS =====
function filterVerifiers() {
    const statusFilter = document.getElementById('verifierStatusFilter').value;
    const dateFrom = document.getElementById('verifierDateFrom').value;
    const dateTo = document.getElementById('verifierDateTo').value;
    
    const rows = document.querySelectorAll('#verifiersTableBody tr');
    
    rows.forEach(row => {
        const rowStatus = row.getAttribute('data-status');
        let showRow = true;
        
        // Status filter
        if (statusFilter !== 'all' && rowStatus !== statusFilter) {
            showRow = false;
        }
        
        // Date filters would be implemented here with actual date data
        
        row.style.display = showRow ? '' : 'none';
    });
}

// ===== LOGIN =====
document.getElementById('loginForm').addEventListener('submit', function (e) {
    e.preventDefault();
    clearAllErrors('loginForm');
    let valid = true;
    const email = document.getElementById('loginEmail').value.trim();
    const password = document.getElementById('loginPassword').value;
    const captchaInput = document.getElementById('loginCaptchaInput').value.trim();
    const rememberEl = document.querySelector('#loginForm .remember-me input[type="checkbox"]');

    if (!email || !isValidEmail(email)) { showError('loginEmailErr'); document.getElementById('loginEmail').classList.add('error'); valid = false; }
    if (!password) { showError('loginPasswordErr', 'Please enter your password'); document.getElementById('loginPassword').classList.add('error'); valid = false; }
    if (!captchaInput) { showError('loginCaptchaErr', 'Please enter the captcha code'); valid = false; }
    else if (captchaInput !== captchas.login) { showError('loginCaptchaErr', 'Captcha does not match. Please try again.'); valid = false; generateCaptcha('login'); }

    if (!valid) { shakeForm('loginForm'); return; }

    const submitBtn = this.querySelector('button[type="submit"]');
    if (submitBtn) submitBtn.disabled = true;

    apiJson('/api/auth/login', {
        method: 'POST',
        body: {
            email: email,
            password: password,
            remember_me: !!(rememberEl && rememberEl.checked)
        }
    }).then(function (result) {
        const res = result.res;
        const data = result.data;
        generateCaptcha('login');
        if (res.status === 200) {
            showToast(data.message || 'Login successful!');
            showDashboard(data.admin);
            document.getElementById('loginForm').reset();
        } else if (res.status === 401) {
            showError('loginPasswordErr', (data && data.error) ? data.error : 'Invalid email or password.');
            document.getElementById('loginPassword').classList.add('error');
            shakeForm('loginForm');
        } else {
            showError('loginPasswordErr', (data && data.error) ? data.error : 'Something went wrong. Please try again.');
            document.getElementById('loginPassword').classList.add('error');
            shakeForm('loginForm');
        }
    }).catch(function () {
        generateCaptcha('login');
        showError('loginPasswordErr', 'Network error. Please try again.');
        document.getElementById('loginPassword').classList.add('error');
        shakeForm('loginForm');
    }).finally(function () {
        if (submitBtn) submitBtn.disabled = false;
    });
});

// ===== SIGNUP =====
document.getElementById('signupForm').addEventListener('submit', function (e) {
    e.preventDefault();
    clearAllErrors('signupForm');
    let valid = true;
    const name = document.getElementById('signupName').value.trim();
    const email = document.getElementById('signupEmail').value.trim();
    const password = document.getElementById('signupPassword').value;
    const confirmPassword = document.getElementById('signupConfirmPassword').value;
    const captchaInput = document.getElementById('signupCaptchaInput').value.trim();

    if (!name) { showError('signupNameErr'); document.getElementById('signupName').classList.add('error'); valid = false; }
    if (!email || !isValidEmail(email)) { showError('signupEmailErr'); document.getElementById('signupEmail').classList.add('error'); valid = false; }
    if (!password || password.length < 8) { showError('signupPasswordErr'); document.getElementById('signupPassword').classList.add('error'); valid = false; }
    if (!confirmPassword || password !== confirmPassword) { showError('signupConfirmPasswordErr'); document.getElementById('signupConfirmPassword').classList.add('error'); valid = false; }
    if (!captchaInput) { showError('signupCaptchaErr', 'Please enter the captcha code'); valid = false; }
    else if (captchaInput !== captchas.signup) { showError('signupCaptchaErr', 'Captcha does not match.'); valid = false; generateCaptcha('signup'); }

    if (!valid) { shakeForm('signupForm'); return; }

    const submitBtn = this.querySelector('button[type="submit"]');
    if (submitBtn) submitBtn.disabled = true;

    apiJson('/api/auth/signup', {
        method: 'POST',
        body: {
            full_name: name,
            email: email,
            password: password,
            confirm_password: confirmPassword
        }
    }).then(function (result) {
        const res = result.res;
        const data = result.data;
        generateCaptcha('signup');
        if (res.status === 201) {
            showToast(data.message || 'Account created successfully!');
            document.getElementById('signupForm').reset();
            checkStrength('');
            setTimeout(function () { showPage('loginPage'); }, 800);
        } else if (res.status === 409) {
            showError('signupEmailErr', (data && data.error) ? data.error : 'An account with this email already exists.');
            document.getElementById('signupEmail').classList.add('error');
            shakeForm('signupForm');
        } else if (res.status === 400 && data.errors) {
            if (data.errors.full_name) { showError('signupNameErr', data.errors.full_name); document.getElementById('signupName').classList.add('error'); }
            if (data.errors.email) { showError('signupEmailErr', data.errors.email); document.getElementById('signupEmail').classList.add('error'); }
            if (data.errors.password) { showError('signupPasswordErr', data.errors.password); document.getElementById('signupPassword').classList.add('error'); }
            if (data.errors.confirm_password) { showError('signupConfirmPasswordErr', data.errors.confirm_password); document.getElementById('signupConfirmPassword').classList.add('error'); }
            shakeForm('signupForm');
        } else {
            showToast((data && data.error) ? data.error : 'Could not create account.');
            shakeForm('signupForm');
        }
    }).catch(function () {
        generateCaptcha('signup');
        showToast('Network error.');
        shakeForm('signupForm');
    }).finally(function () {
        if (submitBtn) submitBtn.disabled = false;
    });
});

// ===== FORGOT =====
document.getElementById('forgotForm').addEventListener('submit', function (e) {
    e.preventDefault();
    clearAllErrors('forgotForm');
    let valid = true;
    const email = document.getElementById('forgotEmail').value.trim();
    const captchaInput = document.getElementById('forgotCaptchaInput').value.trim();

    if (!email || !isValidEmail(email)) { showError('forgotEmailErr'); document.getElementById('forgotEmail').classList.add('error'); valid = false; }
    if (!captchaInput) { showError('forgotCaptchaErr', 'Please enter the captcha code'); valid = false; }
    else if (captchaInput !== captchas.forgot) { showError('forgotCaptchaErr', 'Captcha does not match.'); valid = false; generateCaptcha('forgot'); }

    if (!valid) { shakeForm('forgotForm'); return; }

    const submitBtn = this.querySelector('button[type="submit"]');
    if (submitBtn) submitBtn.disabled = true;

    apiJson('/api/auth/forgot-password', {
        method: 'POST',
        body: { email: email }
    }).then(function (result) {
        const res = result.res;
        const data = result.data;
        generateCaptcha('forgot');
        if (res.status === 200 && data.message) {
            showToast(data.message);
            document.getElementById('forgotForm').reset();
        } else {
            showError('forgotEmailErr', (data && data.error) ? data.error : 'Request failed.');
            shakeForm('forgotForm');
        }
    }).catch(function () {
        generateCaptcha('forgot');
        showToast('Network error.');
        shakeForm('forgotForm');
    }).finally(function () {
        if (submitBtn) submitBtn.disabled = false;
    });
});

// ===== RESET PASSWORD (token from /reset-password?token=...) =====
function initPasswordResetFromUrl() {
    const params = new URLSearchParams(window.location.search);
    const token = params.get('token');
    if (!token) return;

    const overlay = document.createElement('div');
    overlay.id = 'resetPasswordOverlay';
    overlay.className = 'modal active';
    overlay.innerHTML = `
        <div class="modal-content" style="max-width:420px;">
            <div class="modal-header">
                <h3>Reset Password</h3>
                <button type="button" class="close-modal" aria-label="Close">&times;</button>
            </div>
            <form id="resetPasswordForm">
                <div class="form-group">
                    <label>New password <span class="required">*</span></label>
                    <input type="password" id="resetNewPassword" required minlength="8" autocomplete="new-password" />
                </div>
                <div class="form-group">
                    <label>Confirm password <span class="required">*</span></label>
                    <input type="password" id="resetConfirmPassword" required minlength="8" autocomplete="new-password" />
                </div>
                <p id="resetPasswordErr" class="error-msg show" style="display:none;margin-bottom:12px;"></p>
                <button type="submit" class="btn-primary">Update password</button>
            </form>
        </div>`;
    document.body.appendChild(overlay);

    function closeOverlay() {
        overlay.remove();
        history.replaceState({}, '', '/');
        showPage('loginPage');
    }

    overlay.querySelector('.close-modal').addEventListener('click', closeOverlay);
    overlay.addEventListener('click', function (ev) {
        if (ev.target === overlay) closeOverlay();
    });

    overlay.querySelector('#resetPasswordForm').addEventListener('submit', function (ev) {
        ev.preventDefault();
        const np = document.getElementById('resetNewPassword').value;
        const cp = document.getElementById('resetConfirmPassword').value;
        const errEl = document.getElementById('resetPasswordErr');
        errEl.style.display = 'none';

        apiJson('/api/auth/reset-password', {
            method: 'POST',
            body: { token: token, new_password: np, confirm_password: cp }
        }).then(function (result) {
            const res = result.res;
            const data = result.data;
            if (res.status === 200) {
                showToast(data.message || 'Password has been reset successfully.');
                closeOverlay();
            } else {
                errEl.textContent = (data && data.error) ? data.error : 'Reset failed.';
                errEl.style.display = 'block';
            }
        }).catch(function () {
            errEl.textContent = 'Network error.';
            errEl.style.display = 'block';
        });
    });

    document.getElementById('authWrapper').style.display = 'flex';
    document.getElementById('dashboardWrapper').classList.remove('active');
}

initPasswordResetFromUrl();

// Clear errors on input
document.querySelectorAll('input').forEach(input => {
    input.addEventListener('input', function() {
        this.classList.remove('error');
        const err = this.closest('.form-group')?.querySelector('.error-msg');
        if (err) err.classList.remove('show');
    });
});

// Responsive sidebar
window.addEventListener('resize', () => {
    const toggle = document.getElementById('menuToggle');
    if (toggle) toggle.style.display = window.innerWidth <= 768 ? 'flex' : 'none';
});

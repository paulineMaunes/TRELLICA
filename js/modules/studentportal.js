/**
 * Student portal — Dashboard | Attendance | Records (grades)
 * Resolves the logged-in account to a student record by email.
 */
const StudentPortal = (() => {
  let tab = 'dashboard'; // dashboard | attendance | records
  let period = 'Midterm';

  function escapeHtml(s) {
    return String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function currentEmail() {
    const u = (window.Auth && (Auth.getUser?.() || Auth.currentUser?.())) || {};
    return String(u.email || '').toLowerCase().trim();
  }

  async function resolveStudent() {
    const email = currentEmail();
    const students = await BCDB.getAll('students');
    let me = students.find(
      (s) =>
        (s.email && s.email.toLowerCase() === email) ||
        (s.alternateEmail && s.alternateEmail.toLowerCase() === email)
    );
    // Demo fallback: first active student so gmail test account can preview
    if (!me && (email === 'maunes.pauline@gmail.com' || email.includes('@student.laverdad.edu.ph'))) {
      me = students.find((s) => s.isActive !== false) || students[0] || null;
    }
    return me;
  }

  function tabsHtml() {
    const items = [
      { id: 'dashboard', label: 'Dashboard', icon: '🏠' },
      { id: 'attendance', label: 'Attendance', icon: '✓' },
      { id: 'records', label: 'Records', icon: '📊' }
    ];
    return `
      <div class="stu-tabs" role="tablist">
        ${items
          .map(
            (t) => `
          <button type="button" class="stu-tab ${tab === t.id ? 'active' : ''}" data-tab="${t.id}" role="tab">
            <span>${t.icon}</span> ${t.label}
          </button>`
          )
          .join('')}
      </div>`;
  }

  async function render(container) {
    const user = (window.Auth && (Auth.getUser?.() || Auth.currentUser?.())) || {};
    const me = await resolveStudent();

    container.innerHTML = `
      <div class="stu-portal">
        <div class="stu-portal-head">
          <div>
            <h2 style="margin:0;font-size:1.25rem">Student portal</h2>
            <p class="text-muted" style="margin:4px 0 0;font-size:13px">
              ${escapeHtml(user.name || user.email || '')}
              ${me ? ' · linked as <strong>' + escapeHtml((me.lastName || '') + ', ' + (me.firstName || '')) + '</strong>' : ''}
            </p>
          </div>
        </div>
        ${tabsHtml()}
        <div id="stu-tab-body" class="stu-tab-body"></div>
      </div>`;

    container.querySelectorAll('.stu-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        tab = btn.dataset.tab;
        render(container);
      });
    });

    const body = container.querySelector('#stu-tab-body');
    if (!me) {
      body.innerHTML = `
        <div class="card">
          <p>No student profile is linked to <strong>${escapeHtml(user.email || '')}</strong>.</p>
          <p class="text-muted">Ask your instructor to set your school email on your student record. Demo accounts show the first roster student.</p>
        </div>`;
      return;
    }

    if (tab === 'dashboard') await renderDashboard(body, me);
    else if (tab === 'attendance') await renderAttendance(body, me);
    else await renderRecords(body, me);
  }

  async function renderDashboard(el, me) {
    const attendance = (await BCDB.getAll('attendance')).filter((a) => a.studentId === me.id);
    const late = attendance.filter((a) => (a.status || '').toLowerCase() === 'late').length;
    const absent = attendance.filter((a) => (a.status || '').toLowerCase() === 'absent').length;
    const present = attendance.filter((a) => (a.status || '').toLowerCase() === 'present').length;
    const events = (await BCDB.getAll('calendarEvents'))
      .filter((e) => (e.eventDate || e.start || '') >= new Date().toISOString().slice(0, 10))
      .sort((a, b) => (a.eventDate || '').localeCompare(b.eventDate || ''))
      .slice(0, 6);

    const needsExcuse = attendance.filter(
      (a) =>
        ['late', 'absent'].includes((a.status || '').toLowerCase()) && !a.excuseSubmitted
    );

    el.innerHTML = `
      <div class="dash-stats">
        <div class="stat-card"><div class="label">Present</div><div class="value" style="color:#059669">${present}</div></div>
        <div class="stat-card"><div class="label">Late</div><div class="value" style="color:#D97706">${late}</div></div>
        <div class="stat-card"><div class="label">Absent</div><div class="value" style="color:#DC2626">${absent}</div></div>
        <div class="stat-card"><div class="label">Records logged</div><div class="value">${attendance.length}</div></div>
      </div>
      ${
        needsExcuse.length
          ? `<div class="card" style="border-color:#F59E0B;margin-bottom:12px">
              <div class="card-title">Action needed</div>
              <p>You have <strong>${needsExcuse.length}</strong> late/absent meeting(s) without an excuse letter.
              Open the <strong>Attendance</strong> tab to review and mark that you submitted an excuse to your instructor.</p>
            </div>`
          : ''
      }
      <div class="card">
        <div class="card-title">Upcoming</div>
        ${
          events.length === 0
            ? '<p class="text-muted">No upcoming events.</p>'
            : `<ul class="list-plain">${events
                .map(
                  (e) =>
                    `<li><span class="tabular-nums text-muted">${escapeHtml(e.eventDate || '')}</span> · ${escapeHtml(
                      e.title || e.name || 'Event'
                    )}</li>`
                )
                .join('')}</ul>`
        }
      </div>
      <div class="card">
        <div class="card-title">Quick links</div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button class="btn btn-secondary" data-go="attendance">View attendance</button>
          <button class="btn btn-secondary" data-go="records">View grades</button>
        </div>
      </div>`;
    el.querySelectorAll('[data-go]').forEach((b) =>
      b.addEventListener('click', () => {
        tab = b.dataset.go;
        const host = document.getElementById('view-host') || el.closest('#view-host') || el.parentElement?.parentElement;
        // re-render via module
        const root = document.querySelector('#view-host');
        if (root) render(root);
      })
    );
  }

  async function renderAttendance(el, me) {
    const all = (await BCDB.getAll('attendance')).filter((a) => a.studentId === me.id);
    const subjects = await BCDB.getAll('subjects');
    const bySubj = {};
    all.forEach((a) => {
      const key = a.subjectId || a.subject || 'unknown';
      if (!bySubj[key]) bySubj[key] = [];
      bySubj[key].push(a);
    });

    function stats(rows) {
      const present = rows.filter((a) => (a.status || '').toLowerCase() === 'present').length;
      const late = rows.filter((a) => (a.status || '').toLowerCase() === 'late').length;
      const absent = rows.filter((a) => (a.status || '').toLowerCase() === 'absent').length;
      const excused = rows.filter((a) => ['excuse', 'excused'].includes((a.status || '').toLowerCase())).length;
      const meetings = rows.length;
      const rate = meetings ? (((present + late * 0.5 + excused) / meetings) * 100).toFixed(0) : '—';
      return { present, late, absent, excused, meetings, rate };
    }

    const overall = stats(all);

    let blocks = Object.entries(bySubj)
      .map(([key, rows]) => {
        const subj = subjects.find((s) => String(s.id) === String(key));
        const name = subj ? `${subj.code || ''} – ${subj.name || ''}` : rows[0]?.subject || key;
        const st = stats(rows);
        const sorted = rows.slice().sort((a, b) => (b.classDate || '').localeCompare(a.classDate || ''));
        return `
          <div class="card" style="margin-bottom:12px">
            <div class="card-title">${escapeHtml(name)}</div>
            <div class="dash-stats" style="grid-template-columns:repeat(5,1fr);margin-bottom:12px">
              <div class="stat-card"><div class="label">Meetings</div><div class="value">${st.meetings}</div></div>
              <div class="stat-card"><div class="label">Present</div><div class="value">${st.present}</div></div>
              <div class="stat-card"><div class="label">Late</div><div class="value">${st.late}</div></div>
              <div class="stat-card"><div class="label">Absent</div><div class="value">${st.absent}</div></div>
              <div class="stat-card"><div class="label">Standing</div><div class="value">${st.rate}${st.rate !== '—' ? '%' : ''}</div></div>
            </div>
            <table class="data">
              <thead><tr><th>Date</th><th>Status</th><th>Time in</th><th>Excuse</th></tr></thead>
              <tbody>
                ${sorted
                  .map((a) => {
                    const needs =
                      ['late', 'absent'].includes((a.status || '').toLowerCase()) && !a.excuseSubmitted;
                    return `<tr>
                      <td class="tabular-nums">${escapeHtml(a.classDate || '')}</td>
                      <td><span class="badge">${escapeHtml(a.status || '')}</span></td>
                      <td class="tabular-nums">${a.timeIn ? escapeHtml(String(a.timeIn).slice(11, 19) || a.timeIn) : '—'}</td>
                      <td>${
                        a.excuseSubmitted
                          ? 'Submitted'
                          : needs
                            ? `<button class="btn btn-sm btn-secondary stu-excuse" data-id="${a.id}">Mark excuse sent</button>`
                            : '—'
                      }</td>
                    </tr>`;
                  })
                  .join('') || '<tr><td colspan="4" class="text-muted">No records</td></tr>'}
              </tbody>
            </table>
          </div>`;
      })
      .join('');

    if (!blocks) {
      blocks = '<div class="card"><p class="text-muted">No attendance records yet for your account.</p></div>';
    }

    el.innerHTML = `
      <div class="dash-stats" style="margin-bottom:12px">
        <div class="stat-card"><div class="label">Total meetings</div><div class="value">${overall.meetings}</div></div>
        <div class="stat-card"><div class="label">Late</div><div class="value">${overall.late}</div></div>
        <div class="stat-card"><div class="label">Absent</div><div class="value">${overall.absent}</div></div>
        <div class="stat-card"><div class="label">Attendance rate</div><div class="value">${overall.rate}${overall.rate !== '—' ? '%' : ''}</div></div>
      </div>
      ${blocks}`;

    el.querySelectorAll('.stu-excuse').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = +btn.dataset.id;
        const rec = all.find((a) => a.id === id);
        if (!rec) return;
        rec.excuseSubmitted = true;
        rec.excuseSubmittedAt = new Date().toISOString();
        await BCDB.put('attendance', rec);
        if (window.Sync) Sync.queueChange('attendance', rec);
        if (window.TrellicaFirebase && TrellicaFirebase.pushCollectionDoc) {
          try {
            await TrellicaFirebase.pushCollectionDoc('attendance', rec);
          } catch (_) {}
        }
        toast('Excuse marked as submitted — instructor will see this', 'success');
        renderAttendance(el, me);
      });
    });
  }

  async function renderRecords(el, me) {
    const subjects = (await BCDB.getAll('subjects')).filter((s) => s.isActive !== false);
    const enrollments = (await BCDB.getAll('enrollments')).filter(
      (e) => e.studentId === me.id && e.isActive !== false
    );
    const enrolledSubjects = subjects.filter((s) => enrollments.some((e) => e.subjectId === s.id));
    let categories = await BCDB.getAll('categories');
    const grades = (await BCDB.getAll('grades')).filter((g) => g.studentId === me.id);

    // Live refresh every 15s while on records tab
    if (window.__stuRecordsTimer) clearInterval(window.__stuRecordsTimer);
    window.__stuRecordsTimer = setInterval(async () => {
      if (tab !== 'records') {
        clearInterval(window.__stuRecordsTimer);
        return;
      }
      // soft re-render only records body if still mounted
      const host = document.querySelector('#stu-tab-body');
      if (host && tab === 'records') {
        const m = await resolveStudent();
        if (m) await paintRecords(host, m, enrolledSubjects, period);
      }
    }, 15000);

    await paintRecords(el, me, enrolledSubjects, period);

    async function paintRecords(target, student, subjectList, per) {
      const cats = (await BCDB.getAll('categories')).filter(
        (c) => c.isActive !== false && (!c.period || c.period === per)
      );
      const g = (await BCDB.getAll('grades')).filter((x) => x.studentId === student.id);
      const eqFn =
        (window.GradebookModule && GradebookModule.equivalentFromPercent) ||
        function (p) {
          if (p == null || Number.isNaN(p)) return '—';
          if (p >= 97) return '1.00';
          if (p >= 94) return '1.25';
          if (p >= 91) return '1.50';
          if (p >= 88) return '1.75';
          if (p >= 85) return '2.00';
          if (p >= 82) return '2.25';
          if (p >= 79) return '2.50';
          if (p >= 76) return '2.75';
          if (p >= 75) return '3.00';
          if (p >= 70) return '4.00';
          return '5.00';
        };
      const compFn =
        (window.GradebookModule && GradebookModule.componentScore) ||
        function (raw, max, weight) {
          const m = max > 0 ? max : 100;
          const base = (Math.max(0, Number(raw) || 0) / m) * 50 + 50;
          return base * (Number(weight) || 0);
        };

      target.innerHTML = `
        <div class="toolbar">
          <label>Period
            <select id="stu-period">
              <option ${per === 'Midterm' ? 'selected' : ''}>Midterm</option>
              <option ${per === 'Finals' ? 'selected' : ''}>Finals</option>
            </select>
          </label>
          <span class="text-muted" style="font-size:12px">Updates from instructor · auto-refresh every 15s</span>
        </div>
        ${
          subjectList.length === 0
            ? '<div class="card"><p class="text-muted">You are not enrolled in any subject yet.</p></div>'
            : subjectList
                .map((subj) => {
                  let subCats = cats.filter(
                    (c) =>
                      !c.subjectId ||
                      c.subjectId === subj.id ||
                      !c.subject ||
                      c.subject === subj.name ||
                      c.subject === subj.code
                  );
                  if (subCats.length === 0) {
                    subCats = [
                      { id: 'tmp-q', name: 'Quiz', weight: 0.15, maxItems: 1, itemMaxScore: 100 },
                      { id: 'tmp-r', name: 'Recitation', weight: 0.15, maxItems: 1, itemMaxScore: 100 },
                      { id: 'tmp-p', name: 'Project', weight: 0.2, maxItems: 1, itemMaxScore: 100 },
                      { id: 'tmp-e', name: 'Exam', weight: 0.4, maxItems: 1, itemMaxScore: 100 }
                    ];
                  }
                  let totalW = 0;
                  let weightSum = 0;
                  const rows = subCats
                    .map((cat) => {
                      const maxItems = Math.max(1, cat.maxItems || 1);
                      let sum = 0;
                      let maxSum = 0;
                      const parts = [];
                      for (let i = 1; i <= maxItems; i++) {
                        const rec = g.find(
                          (x) =>
                            String(x.categoryId) === String(cat.id) &&
                            x.itemIndex === i &&
                            (x.period === per || !x.period) &&
                            (x.subjectId == null || x.subjectId === subj.id)
                        );
                        const mx = cat.itemMaxScore > 0 ? cat.itemMaxScore : 100;
                        maxSum += mx;
                        if (rec && rec.score != null) {
                          sum += Number(rec.score);
                          parts.push(`${rec.score}/${mx}`);
                        } else parts.push('—');
                      }
                      const w = Number(cat.weight) || 0;
                      weightSum += w;
                      totalW += compFn(sum, maxSum || 100, w);
                      const catPct = maxSum ? ((sum / maxSum) * 100).toFixed(1) : '—';
                      return `<tr>
                        <td>${escapeHtml(cat.name)}</td>
                        <td class="tabular-nums">${(w * 100).toFixed(0)}%</td>
                        <td>${parts.join(', ')}</td>
                        <td class="tabular-nums">${catPct}</td>
                      </tr>`;
                    })
                    .join('');
                  const pct = weightSum > 0 ? totalW / weightSum : totalW;
                  const eq = eqFn(pct);
                  return `
                    <div class="card" style="margin-bottom:12px">
                      <div class="card-title" style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap">
                        <span>${escapeHtml((subj.code || '') + ' – ' + (subj.name || ''))}</span>
                        <span class="tabular-nums"><strong>${pct.toFixed(2)}%</strong> · Eq <strong>${eq}</strong> · ${escapeHtml(per)}</span>
                      </div>
                      <table class="data">
                        <thead><tr><th>Component</th><th>Weight</th><th>Scores</th><th>Component %</th></tr></thead>
                        <tbody>${rows}</tbody>
                      </table>
                    </div>`;
                })
                .join('')
        }`;
      target.querySelector('#stu-period')?.addEventListener('change', (e) => {
        period = e.target.value;
        paintRecords(target, student, subjectList, period);
      });
    }
  }

  return { render };
})();
window.StudentPortal = StudentPortal;

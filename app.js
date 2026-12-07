(() => {
  "use strict";

  const STORAGE_KEY = "odapnote.v1";
  const REVIEW_INTERVALS = [1, 3, 7, 14, 30];
  const labels = { dashboard: "대시보드", notes: "내 오답노트", review: "복습하기" };
  const elements = {
    navItems: [...document.querySelectorAll(".nav-item[data-view]")],
    views: [...document.querySelectorAll(".view-panel")],
    dialog: document.getElementById("note-dialog"),
    form: document.getElementById("note-form"),
    toast: document.getElementById("toast"),
    search: document.getElementById("search-input"),
    subjectFilter: document.getElementById("subject-filter"),
    sortFilter: document.getElementById("sort-filter"),
  };
  let notes = loadNotes();
  let currentView = "dashboard";
  let reviewQueue = [];
  let reviewIndex = 0;
  let answerVisible = false;
  let toastTimer;

  function loadNotes() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (!saved) return [];
      const parsed = JSON.parse(saved);
      if (!Array.isArray(parsed)) throw new Error("저장된 오답노트 형식이 올바르지 않습니다.");
      return parsed.filter((note) =>
        note && typeof note.id === "string" && typeof note.subject === "string" &&
        typeof note.question === "string" && typeof note.answer === "string"
      ).map((note) => ({
        ...note,
        explanation: typeof note.explanation === "string" ? note.explanation : "",
        createdAt: Number.isFinite(note.createdAt) ? note.createdAt : Date.now(),
        dueAt: Number.isFinite(note.dueAt) ? note.dueAt : Date.now(),
        interval: Number.isInteger(note.interval) ? note.interval : 0,
        streak: Number.isInteger(note.streak) ? note.streak : 0,
        attempts: Number.isInteger(note.attempts) ? note.attempts : 0,
        reviewedAt: Number.isFinite(note.reviewedAt) ? note.reviewedAt : null,
      }));
    } catch (error) {
      console.error("오답노트를 불러오지 못했습니다.", error);
      showToast("저장된 오답노트를 불러오지 못했어요.");
      return [];
    }
  }

  function saveNotes() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(notes));
      return true;
    } catch (error) {
      console.error("오답노트를 저장하지 못했습니다.", error);
      showToast("저장에 실패했어요. 브라우저 저장 공간을 확인해주세요.");
      return false;
    }
  }

  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, (char) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    })[char]);
  }

  function localDayStart(timestamp = Date.now()) {
    const date = new Date(timestamp);
    date.setHours(0, 0, 0, 0);
    return date.getTime();
  }

  function dueNotes() {
    const today = localDayStart();
    return notes.filter((note) => !note.dueAt || note.dueAt <= today);
  }

  function formatDate(timestamp) {
    return new Intl.DateTimeFormat("ko-KR", { year: "numeric", month: "short", day: "numeric" }).format(timestamp);
  }

  function showToast(message) {
    elements.toast.textContent = message;
    elements.toast.classList.add("visible");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => elements.toast.classList.remove("visible"), 2600);
  }

  function setView(view) {
    if (!labels[view]) return;
    currentView = view;
    elements.views.forEach((panel) => panel.classList.toggle("active", panel.id === `${view}-view`));
    elements.navItems.forEach((item) => item.classList.toggle("active", item.dataset.view === view));
    document.getElementById("breadcrumb-current").textContent = labels[view];
    if (view === "dashboard") renderDashboard();
    if (view === "notes") renderNotes();
    if (view === "review") renderReview();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function renderStats() {
    const due = dueNotes().length;
    const today = localDayStart();
    const reviewedToday = notes.filter((note) => note.reviewedAt && note.reviewedAt >= today).length;
    const reviewedTotal = notes.reduce((sum, note) => sum + note.attempts, 0);
    const subjects = new Set(notes.map((note) => note.subject.trim()).filter(Boolean)).size;
    document.getElementById("stat-total").innerHTML = `${notes.length}<span>문제</span>`;
    document.getElementById("stat-due").innerHTML = `${due}<span>문제</span>`;
    document.getElementById("stat-reviewed").innerHTML = `${reviewedTotal}<span>회</span>`;
    document.getElementById("stat-subjects").innerHTML = `${subjects}<span>과목</span>`;
    document.getElementById("stat-due-caption").textContent = due ? "복습할 문제가 기다리고 있어요" : "오늘 복습할 문제가 없어요";
    document.getElementById("nav-note-count").textContent = notes.length;
    document.getElementById("nav-due-count").textContent = due;
    const completed = Math.min(reviewedToday, due + reviewedToday);
    const planned = due + reviewedToday;
    document.getElementById("review-progress-label").textContent = `${completed} / ${planned}`;
    document.getElementById("review-progress-fill").style.width = planned ? `${(completed / planned) * 100}%` : "0%";
    document.getElementById("review-encouragement").textContent = due ? `${due}문제만 복습하면 오늘도 충분해요.` : "준비되면 시작해볼까요?";
  }

  function renderDashboard() {
    renderStats();
    const due = dueNotes().length;
    document.getElementById("review-card-description").textContent = due
      ? `기억이 선명할 때 다시 보면 오래 남아요. 오늘 ${due}문제를 복습해보세요.`
      : notes.length ? "오늘 복습할 문제는 없어요. 전체 오답을 다시 살펴볼까요?" : "오답을 기록하면 여기에 복습할 문제가 보여요.";
    const recent = [...notes].sort((a, b) => b.createdAt - a.createdAt).slice(0, 3);
    const list = document.getElementById("recent-notes");
    if (!recent.length) {
      list.innerHTML = `<div class="empty-state"><div class="empty-illustration">✎</div><h3>첫 오답을 기록해볼까요?</h3><p>틀린 문제를 적어두면 복습할 때 더 쉽게 찾을 수 있어요.</p><button class="button button-primary" data-action="add-note">오답 기록하기</button></div>`;
      return;
    }
    list.innerHTML = recent.map((note) => `
      <div class="recent-item">
        <span class="subject-badge">${escapeHtml(note.subject)}</span>
        <div class="recent-item-copy"><strong>${escapeHtml(note.question)}</strong><small>${formatDate(note.createdAt)}</small></div>
        <span class="recent-arrow" aria-hidden="true">›</span>
      </div>`).join("");
  }

  function renderSubjectOptions() {
    const selected = elements.subjectFilter.value;
    const subjects = [...new Set(notes.map((note) => note.subject.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, "ko"));
    elements.subjectFilter.innerHTML = `<option value="">모든 과목</option>${subjects.map((subject) => `<option value="${escapeHtml(subject)}">${escapeHtml(subject)}</option>`).join("")}`;
    if (subjects.includes(selected)) elements.subjectFilter.value = selected;
  }

  function renderNotes() {
    renderSubjectOptions();
    const query = elements.search.value.trim().toLocaleLowerCase("ko");
    const subject = elements.subjectFilter.value;
    const sort = elements.sortFilter.value;
    const filtered = notes.filter((note) => {
      const matchesSearch = !query || [note.subject, note.question, note.answer, note.explanation].some((value) => value.toLocaleLowerCase("ko").includes(query));
      return matchesSearch && (!subject || note.subject === subject);
    });
    if (sort === "oldest") filtered.sort((a, b) => a.createdAt - b.createdAt);
    else if (sort === "subject") filtered.sort((a, b) => a.subject.localeCompare(b.subject, "ko") || b.createdAt - a.createdAt);
    else filtered.sort((a, b) => b.createdAt - a.createdAt);
    document.getElementById("notes-count-caption").textContent = `${filtered.length}개의 문제`;
    const list = document.getElementById("notes-list");
    if (!filtered.length) {
      const hasNotes = notes.length > 0;
      list.innerHTML = `<div class="empty-state"><div class="empty-illustration">${hasNotes ? "⌕" : "✎"}</div><h3>${hasNotes ? "검색 결과가 없어요" : "아직 기록한 오답이 없어요"}</h3><p>${hasNotes ? "검색어나 과목 필터를 바꿔보세요." : "문제와 정답을 적고 나만의 오답노트를 만들어보세요."}</p>${hasNotes ? "" : '<button class="button button-primary" data-action="add-note">첫 오답 기록하기</button>'}</div>`;
      return;
    }
    list.innerHTML = filtered.map((note, index) => `
      <article class="note-row">
        <div class="note-number">${String(index + 1).padStart(2, "0")}</div>
        <div class="note-main">
          <div class="note-meta"><span class="subject-badge">${escapeHtml(note.subject)}</span><span class="note-date">${formatDate(note.createdAt)}</span></div>
          <p class="note-question">${escapeHtml(note.question)}</p>
          <p class="note-answer"><strong>정답</strong>　${escapeHtml(note.answer)}${note.explanation ? `　·　${escapeHtml(note.explanation)}` : ""}</p>
        </div>
        <div class="note-row-actions">
          <button class="small-action" data-action="edit-note" data-id="${escapeHtml(note.id)}" aria-label="오답 수정" title="수정">✎</button>
          <button class="small-action delete" data-action="delete-note" data-id="${escapeHtml(note.id)}" aria-label="오답 삭제" title="삭제">×</button>
        </div>
      </article>`).join("");
  }

  function startReview() {
    const due = dueNotes();
    reviewQueue = (due.length ? due : [...notes]).sort((a, b) => (a.dueAt || 0) - (b.dueAt || 0));
    reviewIndex = 0;
    answerVisible = false;
    setView("review");
  }

  function renderReview() {
    const stage = document.getElementById("review-stage");
    if (!reviewQueue.length) {
      stage.innerHTML = `<div class="review-complete"><div class="complete-icon">✦</div><h2>복습할 오답이 아직 없어요</h2><p>틀린 문제를 기록해두면 나만의 복습 카드가 만들어져요.<br />오늘의 첫 오답을 추가해볼까요?</p><div class="review-complete-actions"><button class="button button-primary" data-action="add-note">오답 기록하기</button><button class="button button-secondary" data-view="dashboard">대시보드로</button></div></div>`;
      return;
    }
    if (reviewIndex >= reviewQueue.length) {
      stage.innerHTML = `<div class="review-complete"><div class="complete-icon">✓</div><h2>오늘의 복습 완료!</h2><p>${reviewQueue.length}문제를 모두 확인했어요.<br />꾸준한 복습이 실력을 만들고 있어요.</p><div class="review-complete-actions"><button class="button button-primary" data-view="dashboard">대시보드로</button><button class="button button-secondary" data-view="notes">오답노트 보기</button></div></div>`;
      return;
    }
    const note = reviewQueue[reviewIndex];
    const dueCount = dueNotes().length;
    stage.innerHTML = `
      <article class="review-stage-card">
        <div class="review-stage-top"><span>${escapeHtml(note.subject)}</span><span class="review-counter">${reviewIndex + 1} <span style="color:#b4b2c0">/ ${reviewQueue.length}</span></span></div>
        <div class="review-stage-progress"><div style="width:${(reviewIndex / reviewQueue.length) * 100}%"></div></div>
        <div class="review-question-label">QUESTION</div>
        <p class="review-question">${escapeHtml(note.question)}</p>
        ${answerVisible ? `<div class="review-answer-box"><div class="review-answer-label">정답</div><p class="review-answer-text">${escapeHtml(note.answer)}</p>${note.explanation ? `<p class="review-explanation">${escapeHtml(note.explanation)}</p>` : ""}</div>` : `<div class="review-answer-box"><p class="review-answer-text" style="color:#aaa8ba">답을 떠올린 뒤 아래 버튼을 눌러 확인해보세요.</p></div>`}
        <div class="review-stage-bottom">
          <span class="review-encouragement">${dueCount ? `복습 예정 ${dueCount}문제` : "전체 오답 복습 중"}</span>
          ${answerVisible
            ? `<div class="review-grade-actions"><button class="button button-review-again" data-action="grade-again">다시 보기</button><button class="button button-review-known" data-action="grade-known">기억했어요 ✓</button></div>`
            : `<button class="button button-primary" data-action="reveal-answer">정답 확인하기 <span aria-hidden="true">→</span></button>`}
        </div>
      </article>`;
  }

  function openNoteDialog(note) {
    elements.form.reset();
    document.getElementById("note-id").value = note ? note.id : "";
    document.getElementById("note-subject").value = note ? note.subject : "";
    document.getElementById("note-question").value = note ? note.question : "";
    document.getElementById("note-answer").value = note ? note.answer : "";
    document.getElementById("note-explanation").value = note ? note.explanation : "";
    document.getElementById("dialog-title").textContent = note ? "오답 수정하기" : "오답 기록하기";
    document.getElementById("dialog-kicker").textContent = note ? "EDIT NOTE" : "NEW NOTE";
    document.getElementById("dialog-submit").textContent = note ? "수정 완료" : "저장하기";
    elements.dialog.showModal();
    document.getElementById("note-subject").focus();
  }

  function submitNote(event) {
    event.preventDefault();
    if (!elements.form.reportValidity()) return;
    const id = document.getElementById("note-id").value;
    const existing = notes.find((note) => note.id === id);
    const data = {
      id: existing ? existing.id : (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`),
      subject: document.getElementById("note-subject").value.trim(),
      question: document.getElementById("note-question").value.trim(),
      answer: document.getElementById("note-answer").value.trim(),
      explanation: document.getElementById("note-explanation").value.trim(),
      createdAt: existing ? existing.createdAt : Date.now(),
      dueAt: existing ? existing.dueAt : localDayStart(),
      interval: existing ? existing.interval : 0,
      streak: existing ? existing.streak : 0,
      attempts: existing ? existing.attempts : 0,
      reviewedAt: existing ? existing.reviewedAt : null,
    };
    if (!data.subject || !data.question || !data.answer) {
      showToast("과목, 문제, 정답을 모두 입력해주세요.");
      return;
    }
    if (existing) notes = notes.map((note) => note.id === id ? data : note);
    else notes.unshift(data);
    if (!saveNotes()) return;
    elements.dialog.close();
    showToast(existing ? "오답을 수정했어요." : "오답을 기록했어요.");
    renderDashboard();
    if (currentView === "notes") renderNotes();
    if (currentView === "review") startReview();
  }

  function gradeNote(remembered) {
    const note = reviewQueue[reviewIndex];
    if (!note) return;
    const now = Date.now();
    const interval = remembered ? REVIEW_INTERVALS[Math.min(note.streak, REVIEW_INTERVALS.length - 1)] : 1;
    const updated = {
      ...note,
      attempts: note.attempts + 1,
      reviewedAt: now,
      streak: remembered ? note.streak + 1 : 0,
      interval,
      dueAt: localDayStart(now + interval * 24 * 60 * 60 * 1000),
    };
    notes = notes.map((item) => item.id === note.id ? updated : item);
    if (!saveNotes()) return;
    reviewQueue[reviewIndex] = updated;
    reviewIndex += 1;
    answerVisible = false;
    renderReview();
    renderStats();
  }

  document.addEventListener("click", (event) => {
    const target = event.target instanceof Element ? event.target.closest("[data-view], [data-action]") : null;
    if (!target) return;
    if (target.dataset.view) {
      setView(target.dataset.view);
      return;
    }
    const { action, id } = target.dataset;
    if (action === "add-note") openNoteDialog();
    if (action === "start-review") startReview();
    if (action === "edit-note") {
      const note = notes.find((item) => item.id === id);
      if (note) openNoteDialog(note);
    }
    if (action === "delete-note") {
      const note = notes.find((item) => item.id === id);
      if (!note || !window.confirm("이 오답을 삭제할까요?")) return;
      notes = notes.filter((item) => item.id !== id);
      if (!saveNotes()) return;
      reviewQueue = reviewQueue.filter((item) => item.id !== id);
      if (currentView === "notes") renderNotes();
      if (currentView === "review") renderReview();
      renderDashboard();
      showToast("오답을 삭제했어요.");
    }
    if (action === "reveal-answer") {
      answerVisible = true;
      renderReview();
    }
    if (action === "grade-again") gradeNote(false);
    if (action === "grade-known") gradeNote(true);
  });

  elements.form.addEventListener("submit", submitNote);
  document.getElementById("dialog-close").addEventListener("click", () => elements.dialog.close());
  document.getElementById("dialog-cancel").addEventListener("click", () => elements.dialog.close());
  elements.dialog.addEventListener("click", (event) => {
    if (event.target === elements.dialog) elements.dialog.close();
  });
  elements.search.addEventListener("input", renderNotes);
  elements.subjectFilter.addEventListener("change", renderNotes);
  elements.sortFilter.addEventListener("change", renderNotes);
  document.getElementById("help-button").addEventListener("click", () => {
    showToast("오답을 기록하고, 복습하기에서 답을 확인한 뒤 기억 여부를 선택해보세요.");
  });
  document.getElementById("today-label").textContent = new Intl.DateTimeFormat("ko-KR", {
    year: "numeric", month: "long", day: "numeric", weekday: "short",
  }).format(new Date());
  renderDashboard();
})();

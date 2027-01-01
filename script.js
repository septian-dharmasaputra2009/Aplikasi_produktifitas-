/**
 * Pusat Produktivitas — script.js
 * Arsitektur modular dengan perbaikan bug:
 * - Alur Arsip terpisah dari daftar Catatan utama (mendukung arsip, unarchive, hapus permanen).
 * - Tanggal lokal (YYYY-MM-DD) untuk kalender, agenda, habit grid, dan heatmap.
 * - Pencarian mencakup judul dan isi teks blok Editor.js.
 * - Ekspor JSON tunggal tanpa listener ganda, impor dengan validasi + opsi Gabungkan/Ganti.
 * - Toast notifikasi non-blokir & pemuatan aman widget Trakteer + Editor.js.
 */
document.addEventListener('DOMContentLoaded', () => {
  const STORAGE_KEY = 'notes-app-data-v3';
  const AUTO_BACKUP_KEY = 'autoBackupData';
  const AUTO_BACKUP_TIME_KEY = 'lastAutoBackupTime';

  const SELECTORS = {
    pages: '.page',
    pageNotes: '#page-notes',
    pageArchive: '#page-archive',
    editorView: '#editor-view',
    addHabitView: '#add-habit-view',
    addHabitTitle: '#add-habit-title',
    habitDetailView: '#habit-detail-view',
    datePickerModal: '#date-picker-modal',
    addMenuOverlay: '#add-menu-overlay',
    addMenuPopup: '#add-menu-popup',
    customReminderPicker: '#custom-reminder-picker',
    pickerInitialView: '#picker-initial-view',
    pickerCalendarView: '#picker-calendar-view',

    navButtons: '.nav-button',
    mainAddButton: '#main-add-button',
    addMenuHabitBtn: '#add-menu-habit-btn',
    addMenuNoteBtn: '#add-menu-note-btn',

    archiveViewBtn: '#archive-view-btn',
    backFromArchiveBtn: '#back-from-archive-btn',
    archiveList: '#archive-list',

    notesList: '#notes-list',
    searchInput: '#search-input',
    backButton: '#back-button',
    editNoteButton: '#edit-note-button',
    noteTitleInput: '#note-title-input',
    noteContentEditor: '#note-content-editor',

    reminderContainer: '#reminder-container',
    openCalendarBtn: '#open-calendar-btn',
    reminderTimeInput: '#reminder-time-input',
    saveReminderBtn: '#save-reminder-btn',
    cancelReminderBtn: '#cancel-reminder-btn',
    pickerErrorMsg: '#picker-error-msg',
    pickerPrevMonthBtn: '#picker-prev-month-btn',
    pickerNextMonthBtn: '#picker-next-month-btn',
    pickerMonthYearDisplay: '#picker-month-year-display',
    pickerCalendarGrid: '#picker-calendar-grid',
    confirmDateBtn: '#confirm-date-btn',

    monthYearDisplay: '#month-year-display',
    prevMonthBtn: '#prev-month-btn',
    nextMonthBtn: '#next-month-btn',
    calendarGrid: '#calendar-grid',
    agendaDateTitle: '#agenda-date-title',
    agendaList: '#agenda-list',

    themeToggleSettings: '#theme-toggle-settings',
    exportDataBtn: '#export-data-btn',
    importDataBtn: '#import-data-btn',
    importFileInput: '#import-file-input',
    trakteerMount: '#trakteer-mount',

    habitsEmptyState: '#habits-empty-state',
    addHabitInitialBtn: '#add-habit-initial-btn',
    habitsGridContainer: '#habits-grid-container',
    backFromAddHabitBtn: '#back-from-add-habit-btn',
    saveHabitBtn: '#save-habit-btn',
    addHabitNameInput: '#add-habit-name',
    colorPicker: '#color-picker',
    habitTypeRadios: 'input[name="habit-type"]',
    quantOptions: '#quant-options',
    addHabitUnitInput: '#add-habit-unit',
    addHabitNotesTextarea: '#add-habit-notes',

    backFromHabitDetailBtn: '#back-from-habit-detail-btn',
    habitDetailTitle: '#habit-detail-title',
    editHabitBtn: '#edit-habit-btn',
    deleteHabitBtn: '#delete-habit-btn',
    currentStreakValue: '#current-streak-value',
    bestStreakValue: '#best-streak-value',
    heatmapContainer: '#heatmap-container',
    habitDetailNotes: '#habit-detail-notes',

    toastContainer: '#toast-container',
  };

  const ui = {};
  for (const [key, selector] of Object.entries(SELECTORS)) {
    const matches = document.querySelectorAll(selector);
    ui[key] = matches.length > 1 ? matches : matches[0] || null;
  }

  const state = {
    notes: [],
    habits: [],
    currentNoteId: null,
    editingHabitId: null,
    isEditingNote: false,
    calendarDate: new Date(),
    selectedAgendaDate: new Date(),
    pickerCalendarDate: new Date(),
    tempReminderDate: null,
    longPressTimer: null,
    isLongPress: false,
    activePage: 'notes',
    returnToArchiveAfterEditor: false,
  };

  let editorInstance = null;

  // =================================================================
  // UTILITAS TANGGAL & TEKS
  // =================================================================
  const dateUtils = {
    toLocalKey(input) {
      const d = new Date(input);
      if (Number.isNaN(d.getTime())) return '';
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      return `${y}-${m}-${day}`;
    },
    startOfDay(input) {
      const d = new Date(input);
      d.setHours(0, 0, 0, 0);
      return d;
    },
    isSameDay(a, b) {
      return this.toLocalKey(a) === this.toLocalKey(b);
    },
  };

  function escapeHtml(text) {
    return String(text ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function extractNoteText(note) {
    if (!note || !note.content || !Array.isArray(note.content.blocks)) return '';
    return plainText(note.content.blocks
      .map((block) => block?.type === 'checklist'
        ? (block.data?.items || []).map((i) => i.text || '').join(' ')
        : block?.data?.text || '')
      .join(' '));
  }

  let autoSaveTimer = null;

  function cleanInline(html) {
    const t = document.createElement('template');
    t.innerHTML = String(html || '');
    const map = { B: 'b', STRONG: 'b', I: 'i', EM: 'i', U: 'u' };
    const walk = (node) => [...node.childNodes].map((n) => {
      if (n.nodeType === 3) return escapeHtml(n.textContent);
      if (n.nodeName === 'BR') return '<br>';
      if (n.nodeName === 'SCRIPT' || n.nodeName === 'STYLE') return '';
      const tag = map[n.nodeName];
      return tag ? `<${tag}>${walk(n)}</${tag}>` : walk(n);
    }).join('');
    return walk(t.content).replace(/<br>$/, '');
  }

  function plainText(html) {
    const t = document.createElement('template');
    t.innerHTML = String(html || '').replace(/<br>/g, ' ');
    return t.content.textContent;
  }

  function serializeEditor() {
    const blocks = [];
    let loose = '';
    const para = (text) => blocks.push({ type: 'paragraph', data: { text } });
    const flush = () => { if (loose) para(cleanInline(loose)); loose = ''; };
    const walk = (parent) => parent.childNodes.forEach((n) => {
      if (n.nodeName !== 'DIV' && n.nodeName !== 'P') {
        loose += n.nodeType === 3 ? escapeHtml(n.textContent) : n.outerHTML || '';
        return;
      }
      flush();
      if (n.querySelector('div,p')) return walk(n);
      const text = cleanInline(n.innerHTML);
      if (!n.classList.contains('todo')) return para(text);
      let last = blocks[blocks.length - 1];
      if (!last || last.type !== 'checklist') blocks.push((last = { type: 'checklist', data: { items: [] } }));
      last.data.items.push({ text, checked: n.dataset.checked === '1' });
    });
    walk(ui.noteContentEditor);
    flush();
    if (blocks.every((b) => b.type === 'paragraph' && !b.data.text)) blocks.length = 0;
    return { blocks };
  }

  function autoSave() {
    clearTimeout(autoSaveTimer);
    if (!ui.editorView.classList.contains('active')) return;
    notesService.saveNote(ui.noteTitleInput.value, serializeEditor());
  }

  function scheduleSave() {
    clearTimeout(autoSaveTimer);
    autoSaveTimer = setTimeout(autoSave, 500);
  }

  function currentLine() {
    let n = window.getSelection().anchorNode;
    while (n && n !== ui.noteContentEditor) {
      if (n.nodeName === 'DIV') return n;
      n = n.parentNode;
    }
    return null;
  }

  let past = [];
  let future = [];
  let historyTimer = null;
  let lastTap = 0;

  function setEditMode(on) {
    state.isEditingNote = on;
    ui.noteContentEditor.contentEditable = on ? 'true' : 'false';
    ui.noteTitleInput.readOnly = !on;
    document.getElementById('format-bar').classList.toggle('hidden', !on);
  }

  function resetHistory() {
    clearTimeout(historyTimer);
    past = [ui.noteContentEditor.innerHTML];
    future = [];
  }

  function record() {
    clearTimeout(historyTimer);
    const now = ui.noteContentEditor.innerHTML;
    if (now === past[past.length - 1]) return;
    past.push(now);
    if (past.length > 100) past.shift();
    future = [];
  }

  function stepHistory(back) {
    record();
    if (back && past.length > 1) future.push(past.pop());
    else if (!back && future.length) past.push(future.pop());
    else return;
    const box = ui.noteContentEditor;
    box.innerHTML = past[past.length - 1];
    box.focus();
    const sel = window.getSelection();
    sel.selectAllChildren(box.lastElementChild || box);
    sel.collapseToEnd();
    scheduleSave();
  }

  function exportTxt() {
    const decode = (html) => {
      const t = document.createElement('template');
      t.innerHTML = String(html || '').replace(/<br>/g, '\n');
      return t.content.textContent;
    };
    const lines = serializeEditor().blocks.flatMap((b) => b.type === 'checklist'
      ? b.data.items.map((i) => `* ${decode(i.text)}`)
      : [decode(b.data.text)]);
    const title = ui.noteTitleInput.value.trim() || 'Tanpa Judul';
    const file = new Blob([[title, '', ...lines].join('\r\n')], { type: 'text/plain;charset=utf-8' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(file);
    link.download = `${title.replace(/[\\/:*?"<>|]/g, '-').slice(0, 80)}.txt`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }

  function setupEditor() {
    const box = ui.noteContentEditor;
    const bar = document.getElementById('format-bar');
    document.execCommand('defaultParagraphSeparator', false, 'div');
    bar.addEventListener('mousedown', (e) => e.preventDefault());
    bar.addEventListener('click', (e) => {
      const cmd = e.target.closest('button')?.dataset.cmd;
      if (!cmd) return;
      if (cmd === 'undo' || cmd === 'redo') return stepHistory(cmd === 'undo');
      record();
      const sel = window.getSelection();
      if (!box.contains(sel.anchorNode)) {
        box.focus();
        sel.selectAllChildren(box);
        sel.collapseToEnd();
      }
      if (cmd === 'todo' || cmd === 'plain') {
        if (!currentLine()) document.execCommand('formatBlock', false, 'div');
        const range = sel.getRangeAt(0);
        const lines = [...box.querySelectorAll('div')].filter((d) => range.intersectsNode(d) && !d.querySelector('div'));
        if (!lines.length && currentLine()) lines.push(currentLine());
        const on = cmd === 'todo' && !lines.every((d) => d.classList.contains('todo'));
        lines.forEach((d) => {
          d.classList.toggle('todo', on);
          if (!on) delete d.dataset.checked;
        });
        if (cmd === 'plain') document.execCommand('removeFormat');
      } else {
        document.execCommand(cmd);
      }
      record();
      scheduleSave();
    });

    box.addEventListener('beforeinput', (e) => {
      const line = currentLine();
      if (!line || !line.classList.contains('todo')) return;
      const sel = window.getSelection();
      let atStart = false;
      if (sel.isCollapsed) {
        const r = document.createRange();
        r.selectNodeContents(line);
        r.setEnd(sel.anchorNode, sel.anchorOffset);
        atStart = r.toString() === '';
      }
      const emptyEnter = e.inputType === 'insertParagraph' && !line.textContent;
      if (emptyEnter || (e.inputType === 'deleteContentBackward' && atStart)) {
        e.preventDefault();
        line.classList.remove('todo');
        delete line.dataset.checked;
        scheduleSave();
      }
    });

    box.addEventListener('input', (e) => {
      if (box.firstChild && box.firstChild.nodeType === 3) document.execCommand('formatBlock', false, 'div');
      const line = currentLine();
      if (e.inputType === 'insertParagraph' && line?.classList.contains('todo')) {
        const prev = line.previousElementSibling;
        if (prev && !prev.textContent && prev.dataset.checked) line.dataset.checked = '1';
        else delete line.dataset.checked;
        if (prev && !prev.textContent) delete prev.dataset.checked;
      }
      clearTimeout(historyTimer);
      historyTimer = setTimeout(record, 300);
      scheduleSave();
    });

    box.addEventListener('click', (e) => {
      const line = e.target.closest('.todo');
      if (!line || e.clientX - line.getBoundingClientRect().left > 30) {
        const now = Date.now();
        if (!state.isEditingNote && now - lastTap < 350) {
          const x = e.clientX;
          const y = e.clientY;
          setEditMode(true);
          notesService.getNoteById(state.currentNoteId) && uiManager.renderReminderUI(notesService.getNoteById(state.currentNoteId));
          box.focus();
          const range = document.caretRangeFromPoint?.(x, y);
          if (range) {
            window.getSelection().removeAllRanges();
            window.getSelection().addRange(range);
          }
        }
        lastTap = now;
        return;
      }
      if (line.dataset.checked) delete line.dataset.checked;
      else line.dataset.checked = '1';
      box.blur();
      record();
      autoSave();
    });

    box.addEventListener('paste', (e) => {
      e.preventDefault();
      document.execCommand('insertText', false, e.clipboardData.getData('text/plain'));
    });

    document.getElementById('export-txt-button').addEventListener('click', exportTxt);
    ui.noteTitleInput.addEventListener('input', scheduleSave);
    window.addEventListener('pagehide', autoSave);
    document.addEventListener('visibilitychange', () => { if (document.hidden) autoSave(); });
  }

  // =================================================================
  // SERVICES
  // =================================================================
  const storageService = {
    saveData() {
      try {
        localStorage.setItem(
          STORAGE_KEY,
          JSON.stringify({
            notes: state.notes,
            habits: state.habits,
          })
        );
      } catch (err) {
        console.error('Gagal menyimpan data:', err);
        uiManager.showToast('Penyimpanan penuh atau tidak tersedia.');
      }
    },

    loadData() {
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (!raw) return;
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed.notes)) {
          state.notes = parsed.notes.map((note) => ({
            id: note.id ?? Date.now() + Math.random(),
            title: note.title || 'Tanpa Judul',
            content: note.content || { blocks: [] },
            pinned: Boolean(note.pinned),
            isArchived: Boolean(note.isArchived),
            reminderTimestamp: note.reminderTimestamp || null,
            updatedAt: note.updatedAt || null,
          }));
        }
        state.habits = Array.isArray(parsed.habits) ? parsed.habits : [];
      } catch (err) {
        console.error('Gagal memuat data:', err);
        state.notes = [];
        state.habits = [];
      }
    },

    buildBackupPayload() {
      return JSON.stringify(
        {
          version: 'v3',
          exportedAt: new Date().toISOString(),
          notes: state.notes,
          habits: state.habits,
        },
        null,
        2
      );
    },

    exportData() {
      const payload = this.buildBackupPayload();
      const blob = new Blob([payload], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `pusat_produktivitas_backup_${dateUtils.toLocalKey(new Date())}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 250);
      uiManager.showToast('Backup JSON berhasil diunduh.');
    },

    importData(file) {
      if (!file) return;
      const reader = new FileReader();
      reader.onload = (event) => {
        try {
          const parsed = JSON.parse(event.target.result);
          if (!parsed || !Array.isArray(parsed.notes) || !Array.isArray(parsed.habits)) {
            uiManager.showToast('Format file backup tidak valid.');
            return;
          }

          const shouldMerge = confirm(
            'OK = Gabungkan (Merge) dengan data yang ada.\nBatal = Tinjau opsi Ganti Semua (Replace).'
          );

          if (shouldMerge) {
            const noteIds = new Set(state.notes.map((n) => n.id));
            let addedNotes = 0;
            parsed.notes.forEach((n) => {
              if (!noteIds.has(n.id)) {
                state.notes.push({
                  ...n,
                  isArchived: Boolean(n.isArchived),
                  pinned: Boolean(n.pinned),
                });
                addedNotes++;
              }
            });

            const habitIds = new Set(state.habits.map((h) => h.id));
            let addedHabits = 0;
            parsed.habits.forEach((h) => {
              if (!habitIds.has(h.id)) {
                state.habits.push({ ...h, history: Array.isArray(h.history) ? h.history : [] });
                addedHabits++;
              }
            });

            this.saveData();
            uiManager.refreshAllViews();
            uiManager.showToast(`Digabung: +${addedNotes} catatan, +${addedHabits} habit.`);
            return;
          }

          const shouldReplace = confirm(
            'Ganti seluruh catatan dan habit saat ini dengan isi file backup?'
          );
          if (!shouldReplace) return;

          state.notes = parsed.notes.map((n) => ({
            ...n,
            isArchived: Boolean(n.isArchived),
            pinned: Boolean(n.pinned),
          }));
          state.habits = parsed.habits.map((h) => ({
            ...h,
            history: Array.isArray(h.history) ? h.history : [],
          }));
          this.saveData();
          uiManager.refreshAllViews();
          uiManager.showToast('Data berhasil diganti dari backup.');
        } catch (err) {
          console.error('Import error:', err);
          uiManager.showToast('Gagal membaca file JSON.');
        }
      };
      reader.readAsText(file);
    },

    autoBackup() {
      const now = Date.now();
      const lastBackup = Number(localStorage.getItem(AUTO_BACKUP_TIME_KEY) || '0');
      const oneDay = 24 * 60 * 60 * 1000;
      if (now - lastBackup > oneDay) {
        try {
          localStorage.setItem(AUTO_BACKUP_KEY, this.buildBackupPayload());
          localStorage.setItem(AUTO_BACKUP_TIME_KEY, String(now));
        } catch (err) {
          console.warn('Auto backup dilewati:', err);
        }
      }
    },
  };

  const notesService = {
    getNoteById(id) {
      return state.notes.find((n) => String(n.id) === String(id)) || null;
    },

    archiveExpiredNotes() {
      const now = Date.now();
      let changed = false;
      state.notes.forEach((note) => {
        if (!note.isArchived && !note.pinned && note.reminderTimestamp) {
          const ts = new Date(note.reminderTimestamp).getTime();
          if (!Number.isNaN(ts) && ts < now) {
            note.isArchived = true;
            changed = true;
          }
        }
      });
      if (changed) storageService.saveData();
    },

    saveNote(title, content) {
      const cleanTitle = (title || '').trim();
      const hasBlocks = content && Array.isArray(content.blocks) && content.blocks.length > 0;
      const nowIso = new Date().toISOString();

      if (state.currentNoteId) {
        const note = this.getNoteById(state.currentNoteId);
        if (note) {
          note.title = cleanTitle || note.title || 'Tanpa Judul';
          if (content) note.content = content;
          note.updatedAt = nowIso;
        }
      } else if (cleanTitle || hasBlocks) {
        const newNote = {
          id: Date.now(),
          title: cleanTitle || 'Tanpa Judul',
          content: content || { blocks: [] },
          pinned: false,
          isArchived: false,
          reminderTimestamp: state.tempReminderDate ? state.tempReminderDate.toISOString() : null,
          updatedAt: nowIso,
        };
        state.notes.push(newNote);
        state.currentNoteId = newNote.id;
        state.tempReminderDate = null;
      }
      storageService.saveData();
    },

    archiveNote(id) {
      const note = this.getNoteById(id);
      if (!note) return;
      note.isArchived = true;
      note.pinned = false;
      note.updatedAt = new Date().toISOString();
      storageService.saveData();
    },

    unarchiveNote(id) {
      const note = this.getNoteById(id);
      if (!note) return;
      note.isArchived = false;
      note.updatedAt = new Date().toISOString();
      storageService.saveData();
    },

    deleteNote(id) {
      state.notes = state.notes.filter((n) => String(n.id) !== String(id));
      storageService.saveData();
    },

    togglePin(id) {
      const note = this.getNoteById(id);
      if (!note || note.isArchived) return;
      note.pinned = !note.pinned;
      storageService.saveData();
    },

    setReminder(date) {
      const note = state.currentNoteId ? this.getNoteById(state.currentNoteId) : null;
      if (note) {
        note.reminderTimestamp = date ? date.toISOString() : null;
        note.updatedAt = new Date().toISOString();
      } else {
        state.tempReminderDate = date;
      }
      storageService.saveData();
    },
  };

  const habitsService = {
    getHabitById(id) {
      return state.habits.find((h) => String(h.id) === String(id)) || null;
    },

    saveHabit(data) {
      if (state.editingHabitId) {
        const habit = this.getHabitById(state.editingHabitId);
        if (habit) Object.assign(habit, data);
      } else {
        state.habits.push({
          id: Date.now(),
          ...data,
          history: [],
        });
      }
      storageService.saveData();
      state.editingHabitId = null;
    },

    deleteHabit(id) {
      state.habits = state.habits.filter((h) => String(h.id) !== String(id));
      storageService.saveData();
    },

    updateHistory(habit, date, value) {
      const key = dateUtils.toLocalKey(date);
      if (!Array.isArray(habit.history)) habit.history = [];
      const idx = habit.history.findIndex((h) => dateUtils.toLocalKey(h.date) === key);

      if (value === null) {
        if (idx !== -1) habit.history.splice(idx, 1);
      } else if (idx !== -1) {
        habit.history[idx].value = value;
      } else {
        habit.history.push({ date: dateUtils.startOfDay(date).toISOString(), value });
      }
      storageService.saveData();
    },

    calculateStreaks(habit) {
      if (!Array.isArray(habit.history) || habit.history.length === 0) {
        return { current: 0, best: 0 };
      }

      const completed = habit.history.filter((entry) => {
        if (habit.type === 'yesno') return entry.value === 1;
        return Number(entry.value) > 0;
      });

      if (completed.length === 0) return { current: 0, best: 0 };

      const uniqueKeys = [...new Set(completed.map((e) => dateUtils.toLocalKey(e.date)))].sort();
      const uniqueDates = uniqueKeys.map((k) => {
        const [y, m, d] = k.split('-').map(Number);
        return new Date(y, m - 1, d);
      });

      let best = 1;
      let run = 1;
      for (let i = 1; i < uniqueDates.length; i++) {
        const diffDays = Math.round((uniqueDates[i] - uniqueDates[i - 1]) / 86400000);
        if (diffDays === 1) {
          run++;
        } else {
          best = Math.max(best, run);
          run = 1;
        }
      }
      best = Math.max(best, run);

      const today = dateUtils.startOfDay(new Date());
      const lastDate = uniqueDates[uniqueDates.length - 1];
      const diffFromToday = Math.round((today - lastDate) / 86400000);
      const current = diffFromToday > 1 ? 0 : run;

      return { current, best };
    },
  };

  const calendarService = {
    getNotesForDate(date) {
      const targetKey = dateUtils.toLocalKey(date);
      return state.notes.filter(
        (note) => note.reminderTimestamp && dateUtils.toLocalKey(note.reminderTimestamp) === targetKey
      );
    },

    getDatesWithNotesInMonth(date) {
      const month = date.getMonth();
      const year = date.getFullYear();
      const days = state.notes
        .filter((note) => {
          if (!note.reminderTimestamp) return false;
          const d = new Date(note.reminderTimestamp);
          return d.getMonth() === month && d.getFullYear() === year;
        })
        .map((note) => new Date(note.reminderTimestamp).getDate());
      return [...new Set(days)];
    },
  };

  // =================================================================
  // UI MANAGER
  // =================================================================
  const uiManager = {
    showToast(message) {
      if (!ui.toastContainer) return;
      const el = document.createElement('div');
      el.className = 'toast';
      el.textContent = message;
      ui.toastContainer.appendChild(el);
      setTimeout(() => {
        el.style.opacity = '0';
        el.style.transition = 'opacity 0.25s ease';
        setTimeout(() => el.remove(), 260);
      }, 2400);
    },

    applyTheme(theme) {
      const isLight = theme === 'light';
      document.body.classList.toggle('light-mode', isLight);
      localStorage.setItem('theme', isLight ? 'light' : 'dark');
      if (ui.themeToggleSettings) {
        ui.themeToggleSettings.textContent = isLight ? '☀️' : '🌙';
      }
    },

    navigateToPage(pageId) {
      state.activePage = pageId;
      ui.pages.forEach((page) => page.classList.remove('active'));
      const target = document.getElementById(`page-${pageId}`);
      if (target) target.classList.add('active');

      ui.navButtons.forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.page === pageId);
      });

      if (pageId === 'notes') this.renderNotes(ui.searchInput ? ui.searchInput.value : '');
      if (pageId === 'archive') this.renderArchivedNotes();
      if (pageId === 'habits') this.renderHabitsPage();
      if (pageId === 'calendar') {
        this.renderCalendar();
        this.renderAgenda(state.selectedAgendaDate);
      }
    },

    showOverlay(element) {
      if (element) element.classList.add('active');
    },

    hideOverlay(element) {
      if (element) element.classList.remove('active');
    },

    toggleMenu(show) {
      ui.addMenuOverlay.classList.toggle('hidden', !show);
      ui.addMenuPopup.classList.toggle('hidden', !show);
    },

    createNoteListItem(note, { isArchive = false } = {}) {
      const li = document.createElement('li');
      li.dataset.id = note.id;
      if (note.pinned && !isArchive) li.classList.add('pinned');

      const titleSpan = document.createElement('span');
      titleSpan.className = 'note-title';
      titleSpan.textContent = `${note.pinned && !isArchive ? '📌 ' : ''}${note.title || 'Tanpa Judul'}`;
      li.appendChild(titleSpan);

      const widgetArea = document.createElement('div');
      widgetArea.className = 'note-widget-area';
      const blocks = note.content && Array.isArray(note.content.blocks) ? note.content.blocks : [];
      let totalTasks = 0;
      let checkedTasks = 0;
      blocks.forEach((b) => {
        if (b.type === 'checklist' && b.data && Array.isArray(b.data.items)) {
          totalTasks += b.data.items.length;
          checkedTasks += b.data.items.filter((item) => item.checked).length;
        }
      });

      if (totalTasks > 0) {
        const pct = Math.round((checkedTasks / totalTasks) * 100);
        const chart = document.createElement('div');
        chart.className = 'progress-chart';
        chart.style.setProperty('--progress-percent', `${pct}%`);
        chart.innerHTML = `<span>${pct}%</span>`;
        widgetArea.appendChild(chart);
      }
      li.appendChild(widgetArea);

      if (isArchive) {
        const restoreBtn = document.createElement('button');
        restoreBtn.type = 'button';
        restoreBtn.className = 'unarchive-btn';
        restoreBtn.textContent = 'Pulihkan';
        restoreBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          notesService.unarchiveNote(note.id);
          this.renderArchivedNotes();
          this.showToast('Catatan dipulihkan ke daftar utama.');
        });
        li.appendChild(restoreBtn);
      }

      const deleteBtn = document.createElement('button');
      deleteBtn.type = 'button';
      deleteBtn.className = 'delete-note-btn';
      deleteBtn.title = isArchive ? 'Hapus permanen' : 'Arsipkan catatan';
      deleteBtn.setAttribute('aria-label', deleteBtn.title);
      deleteBtn.innerHTML = isArchive ? '&times;' : ui.archiveViewBtn.innerHTML;
      deleteBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (isArchive) {
          if (confirm('Hapus catatan ini secara permanen?')) {
            notesService.deleteNote(note.id);
            this.renderArchivedNotes();
            this.showToast('Catatan dihapus permanen.');
          }
        } else {
          notesService.archiveNote(note.id);
          this.renderNotes(ui.searchInput ? ui.searchInput.value : '');
          this.showToast('Catatan dipindahkan ke Arsip.');
        }
      });
      li.appendChild(deleteBtn);

      li.addEventListener('click', () => {
        if (state.isLongPress) return;
        state.returnToArchiveAfterEditor = isArchive;
        this.openNoteEditor(note, { startInEdit: false });
      });

      return li;
    },

    renderNotes(query = '') {
      const q = query.trim().toLowerCase();
      const list = state.notes
        .filter((n) => !n.isArchived)
        .filter((n) => {
          if (!q) return true;
          const titleMatch = (n.title || '').toLowerCase().includes(q);
          const bodyMatch = extractNoteText(n).toLowerCase().includes(q);
          return titleMatch || bodyMatch;
        })
        .sort((a, b) => Number(b.pinned) - Number(a.pinned) || Number(b.id) - Number(a.id));

      ui.notesList.innerHTML = '';
      if (list.length === 0) {
        const empty = document.createElement('p');
        empty.className = 'empty-state';
        empty.textContent = q ? 'Catatan tidak ditemukan.' : 'Belum ada catatan.';
        ui.notesList.appendChild(empty);
        return;
      }

      list.forEach((note) => ui.notesList.appendChild(this.createNoteListItem(note, { isArchive: false })));
    },

    renderArchivedNotes() {
      const archived = state.notes
        .filter((n) => n.isArchived)
        .sort((a, b) => Number(b.id) - Number(a.id));

      ui.archiveList.innerHTML = '';
      if (archived.length === 0) {
        const empty = document.createElement('p');
        empty.className = 'empty-state';
        empty.textContent = 'Arsip Anda kosong.';
        ui.archiveList.appendChild(empty);
        return;
      }

      archived.forEach((note) => ui.archiveList.appendChild(this.createNoteListItem(note, { isArchive: true })));
    },

    destroyEditor() {
      clearTimeout(autoSaveTimer);
      editorInstance = null;
    },

    mountEditor(data, focus) {
      const box = ui.noteContentEditor;
      const blocks = data && Array.isArray(data.blocks) ? data.blocks : [];
      box.innerHTML = blocks.map((b) => {
        if (b.type === 'checklist') {
          return (b.data?.items || []).map((i) =>
            `<div class="todo"${i.checked ? ' data-checked="1"' : ''}>${cleanInline(i.text) || '<br>'}</div>`).join('');
        }
        return `<div>${cleanInline(b.data?.text) || '<br>'}</div>`;
      }).join('') || '<div><br></div>';
      editorInstance = { save: async () => serializeEditor() };
      if (focus) box.focus();
    },

    openNoteEditor(note = null, { startInEdit = false } = {}) {
      state.currentNoteId = note ? note.id : null;
      state.tempReminderDate = null;
      state.isEditingNote = !note;

      ui.noteTitleInput.value = note ? note.title : '';
      ui.noteTitleInput.readOnly = !state.isEditingNote;
      ui.editNoteButton.classList.toggle('hidden', state.isEditingNote);
      ui.customReminderPicker.classList.remove('active');
      ui.reminderContainer.style.display = 'block';

      this.mountEditor(note ? note.content : null, !note);
      resetHistory();
      setEditMode(!note);

      this.renderReminderUI(note);
      this.showOverlay(ui.editorView);
    },

    closeNoteEditor() {
      this.destroyEditor();
      this.hideOverlay(ui.editorView);
      state.currentNoteId = null;
      state.isEditingNote = false;
    },

    renderNoteContentAsHtml(content) {
      if (!content || !Array.isArray(content.blocks) || content.blocks.length === 0) {
        return '<p><i>Catatan ini kosong.</i></p>';
      }

      return content.blocks
        .map((block, blockIndex) => {
          if (block.type === 'paragraph') {
            return `<p>${block.data?.text || ''}</p>`;
          }
          if (block.type === 'checklist' && Array.isArray(block.data?.items)) {
            const itemsHtml = block.data.items
              .map(
                (item, itemIndex) => `
                  <div class="checklist-item-readonly ${item.checked ? 'checked' : ''}">
                    <input type="checkbox" class="readonly-checkbox" ${item.checked ? 'checked' : ''} data-block-index="${blockIndex}" data-item-index="${itemIndex}" />
                    <label>${escapeHtml(item.text || '')}</label>
                  </div>`
              )
              .join('');
            return `<div class="checklist-readonly">${itemsHtml}</div>`;
          }
          return '';
        })
        .join('');
    },

    renderReminderUI(note) {
      ui.reminderContainer.innerHTML = '';
      const ts = note ? note.reminderTimestamp : state.tempReminderDate;

      if (ts) {
        const chip = document.createElement('div');
        chip.className = 'reminder-chip';
        const d = new Date(ts);
        const formatted = d.toLocaleDateString('id-ID', {
          day: 'numeric',
          month: 'short',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        });
        chip.textContent = `⏰ ${formatted}`;

        if (state.isEditingNote) {
          const removeBtn = document.createElement('button');
          removeBtn.type = 'button';
          removeBtn.className = 'remove-reminder-btn';
          removeBtn.dataset.action = 'remove-reminder';
          removeBtn.setAttribute('aria-label', 'Hapus pengingat');
          removeBtn.innerHTML = '&times;';
          chip.appendChild(removeBtn);
          chip.dataset.action = 'edit-reminder';
        }
        ui.reminderContainer.appendChild(chip);
        const cal = document.createElement('button');
        cal.type = 'button';
        cal.className = 'add-reminder-btn';
        cal.dataset.action = 'to-calendar';
        cal.textContent = 'Tambahkan ke Kalender HP';
        ui.reminderContainer.appendChild(cal);
      } else if (state.isEditingNote) {
        const addBtn = document.createElement('button');
        addBtn.type = 'button';
        addBtn.className = 'add-reminder-btn';
        addBtn.dataset.action = 'add-reminder';
        addBtn.textContent = '+ Tambah Pengingat';
        ui.reminderContainer.appendChild(addBtn);
      }
    },

    toggleReminderPicker(show) {
      ui.customReminderPicker.classList.toggle('active', show);
      ui.reminderContainer.style.display = show ? 'none' : 'block';
      if (show) {
        const note = state.currentNoteId ? notesService.getNoteById(state.currentNoteId) : null;
        const baseDate = note && note.reminderTimestamp ? new Date(note.reminderTimestamp) : state.tempReminderDate;
        state.tempReminderDate = baseDate ? new Date(baseDate) : null;
        state.pickerCalendarDate = baseDate ? new Date(baseDate) : new Date();
        if (baseDate && ui.reminderTimeInput) {
          const hh = String(baseDate.getHours()).padStart(2, '0');
          const mm = String(baseDate.getMinutes()).padStart(2, '0');
          ui.reminderTimeInput.value = `${hh}:${mm}`;
        }
        this.updateReminderDateDisplay();
        this.switchToPickerView('initial');
      }
    },

    switchToPickerView(viewName) {
      const isCalendar = viewName === 'calendar';
      ui.pickerInitialView.classList.toggle('active', !isCalendar);
      ui.pickerCalendarView.classList.toggle('active', isCalendar);
      if (isCalendar) this.renderPickerCalendar();
    },

    renderPickerCalendar() {
      const grid = ui.pickerCalendarGrid;
      grid.innerHTML = '';
      const date = state.pickerCalendarDate;
      const month = date.getMonth();
      const year = date.getFullYear();

      ui.pickerMonthYearDisplay.textContent = `${date.toLocaleDateString('id-ID', { month: 'long' })} ${year}`;

      const firstDay = new Date(year, month, 1).getDay();
      const daysInMonth = new Date(year, month + 1, 0).getDate();

      for (let i = 0; i < firstDay; i++) {
        grid.appendChild(document.createElement('div'));
      }

      for (let day = 1; day <= daysInMonth; day++) {
        const cell = document.createElement('div');
        cell.className = 'calendar-day';
        cell.textContent = day;
        cell.dataset.day = day;

        if (
          state.tempReminderDate &&
          day === state.tempReminderDate.getDate() &&
          month === state.tempReminderDate.getMonth() &&
          year === state.tempReminderDate.getFullYear()
        ) {
          cell.classList.add('selected');
        }
        grid.appendChild(cell);
      }
    },

    updateReminderDateDisplay() {
      const span = ui.openCalendarBtn?.querySelector('span');
      if (!span) return;
      span.textContent = state.tempReminderDate
        ? state.tempReminderDate.toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' })
        : 'Pilih Tanggal...';
    },

    renderCalendar() {
      const grid = ui.calendarGrid;
      const date = state.calendarDate;
      const month = date.getMonth();
      const year = date.getFullYear();

      ui.monthYearDisplay.textContent = `${date.toLocaleDateString('id-ID', { month: 'long' })} ${year}`;

      const firstDay = new Date(year, month, 1).getDay();
      const daysInMonth = new Date(year, month + 1, 0).getDate();
      const today = new Date();
      const datesWithNotes = calendarService.getDatesWithNotesInMonth(date);

      grid.innerHTML = '';
      for (let i = 0; i < firstDay; i++) {
        grid.appendChild(document.createElement('div'));
      }

      for (let day = 1; day <= daysInMonth; day++) {
        const cellDate = new Date(year, month, day);
        const cell = document.createElement('div');
        cell.className = 'calendar-day';
        cell.dataset.date = dateUtils.toLocalKey(cellDate);
        cell.innerHTML = `<span>${day}</span>`;

        if (datesWithNotes.includes(day)) {
          const dot = document.createElement('div');
          dot.className = 'note-indicator';
          cell.appendChild(dot);
        }

        if (dateUtils.isSameDay(cellDate, today)) {
          cell.classList.add('current-day');
        }
        if (dateUtils.isSameDay(cellDate, state.selectedAgendaDate)) {
          cell.classList.add('selected');
        }
        grid.appendChild(cell);
      }
    },

    renderAgenda(date) {
      ui.agendaDateTitle.textContent = `Jadwal untuk ${date.toLocaleDateString('id-ID', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
      })}`;

      const notesForDay = calendarService.getNotesForDate(date);
      ui.agendaList.innerHTML = '';

      if (notesForDay.length === 0) {
        ui.agendaList.innerHTML = '<p class="empty-state">Tidak ada jadwal untuk hari ini.</p>';
        return;
      }

      notesForDay.forEach((note) => {
        const item = document.createElement('div');
        item.className = 'agenda-item';
        const timeStr = new Date(note.reminderTimestamp).toLocaleTimeString('id-ID', {
          hour: '2-digit',
          minute: '2-digit',
        });
        const preview = extractNoteText(note).slice(0, 120) || 'Catatan ini berisi blok checklist.';

        item.innerHTML = `
          <div class="agenda-time">${escapeHtml(timeStr)}</div>
          <div class="agenda-details">
            <h4>${escapeHtml(note.title || 'Tanpa Judul')}</h4>
            <p>${escapeHtml(preview)}</p>
          </div>
          <button type="button" class="agenda-read-more" data-id="${note.id}">Lihat selengkapnya</button>
        `;
        ui.agendaList.appendChild(item);
      });
    },

    toggleDatePicker(show) {
      if (!ui.datePickerModal) return;
      if (show) {
        this.populatePickers();
        ui.datePickerModal.classList.add('active');
      } else {
        ui.datePickerModal.classList.remove('active');
      }
    },

    populatePickers() {
      const monthScroller = document.getElementById('month-scroller');
      const yearScroller = document.getElementById('year-scroller');
      monthScroller.innerHTML = '';
      yearScroller.innerHTML = '';

      const selectedMonth = state.calendarDate.getMonth();
      const selectedYear = state.calendarDate.getFullYear();
      const months = [
        'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
        'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
      ];

      months.forEach((name, idx) => {
        const el = document.createElement('div');
        el.className = 'scroll-item';
        el.textContent = name;
        el.dataset.month = idx;
        if (idx === selectedMonth) el.classList.add('selected');
        monthScroller.appendChild(el);
      });

      const currentYear = new Date().getFullYear();
      for (let year = currentYear + 2; year >= 1990; year--) {
        const el = document.createElement('div');
        el.className = 'scroll-item';
        el.textContent = year;
        el.dataset.year = year;
        if (year === selectedYear) el.classList.add('selected');
        yearScroller.appendChild(el);
      }

      monthScroller.querySelector('.selected')?.scrollIntoView({ block: 'center' });
      yearScroller.querySelector('.selected')?.scrollIntoView({ block: 'center' });
    },

    renderHabitsPage() {
      const hasHabits = state.habits.length > 0;
      ui.habitsEmptyState.style.display = hasHabits ? 'none' : 'block';
      ui.habitsGridContainer.style.display = hasHabits ? 'grid' : 'none';
      if (hasHabits) this.renderHabitsGrid();
    },

    renderHabitsGrid() {
      const grid = ui.habitsGridContainer;
      const oldScroll = grid.dataset.ready ? grid.scrollLeft : null;
      grid.innerHTML = '';

      const dates = Array.from({ length: 10 }, (_, i) => {
        const d = new Date();
        d.setDate(d.getDate() + i - 7);
        return d;
      });
      const todayKey = dateUtils.toLocalKey(new Date());
      const dayNames = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
      const add = (cls, html) => {
        const el = document.createElement('div');
        el.className = cls;
        el.innerHTML = html;
        grid.appendChild(el);
        return el;
      };

      add('habit-corner', '');
      dates.forEach((d) => {
        const today = dateUtils.toLocalKey(d) === todayKey ? ' today' : '';
        add(`grid-header-cell${today}`, `<span>${dayNames[d.getDay()]}</span><span>${d.getDate()}</span>`);
      });

      state.habits.forEach((habit) => {
        const color = escapeHtml(habit.color || '#b4532a');
        const past = (habit.history || []).filter((h) => dateUtils.toLocalKey(h.date) <= todayKey);
        const streak = habitsService.calculateStreaks({ ...habit, history: past }).current;
        const pct = (Math.min(streak, 7) / 7) * 100;
        const name = add('grid-habit-name',
          `<span class="habit-ring" title="${Math.min(streak, 7)}/7 hari" style="background:conic-gradient(${color} ${pct}%, var(--line) 0)"></span><span style="color:${color}">${escapeHtml(habit.name)}</span>`);
        name.dataset.id = habit.id;

        dates.forEach((d) => {
          const key = dateUtils.toLocalKey(d);
          const entry = past.find((h) => dateUtils.toLocalKey(h.date) === key);
          let html = '<span class="mark-empty">×</span>';
          if (entry && Number(entry.value) > 0) {
            html = habit.type === 'yesno'
              ? `<span class="mark-done" style="color:${color}">✓</span>`
              : `<span style="color:${color}">${escapeHtml(entry.value)}</span><span class="unit">${escapeHtml(habit.unit || '')}</span>`;
          }
          const cell = add(`grid-data-cell${key === todayKey ? ' today' : ''}${key > todayKey ? ' future' : ''}`, html);
          cell.dataset.id = habit.id;
          cell.dataset.date = key;
        });
      });

      grid.dataset.ready = '1';
      const toToday = () => {
        const cell = grid.querySelector('.grid-header-cell');
        grid.scrollLeft = oldScroll ?? cell.offsetWidth * 5;
      };
      if (grid.offsetWidth) toToday();
      else {
        delete grid.dataset.ready;
        requestAnimationFrame(() => {
          if (!grid.offsetWidth) return;
          toToday();
          grid.dataset.ready = '1';
        });
      }
    },

    openAddHabitView(habit = null) {
      state.editingHabitId = habit ? habit.id : null;
      if (ui.addHabitTitle) {
        ui.addHabitTitle.textContent = habit ? 'Edit Kebiasaan' : 'Kebiasaan Baru';
      }
      ui.addHabitNameInput.value = habit ? habit.name : '';
      ui.addHabitNotesTextarea.value = habit ? habit.notes || '' : '';
      ui.addHabitUnitInput.value = habit && habit.unit ? habit.unit : '';

      const targetColor = habit ? habit.color : '#b4532a';
      ui.colorPicker.querySelectorAll('.color-option').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.color === targetColor);
      });

      const type = habit ? habit.type : 'yesno';
      document.getElementById(type === 'yesno' ? 'type-yesno' : 'type-quant').checked = true;
      ui.quantOptions.classList.toggle('hidden', type !== 'quantifiable');

      this.showOverlay(ui.addHabitView);
    },

    renderHeatmap(habit) {
      const done = new Set((habit.history || [])
        .filter((h) => Number(h.value) > 0)
        .map((h) => dateUtils.toLocalKey(h.date)));
      const today = dateUtils.startOfDay(new Date());
      const todayKey = dateUtils.toLocalKey(today);
      const year = today.getFullYear();
      const months = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
      const color = escapeHtml(habit.color || '#b4532a');

      const onSwatch = document.getElementById('hm-legend-on-swatch');
      if (onSwatch) onSwatch.style.background = color;

      const start = new Date(year, 0, 1);
      start.setDate(start.getDate() - start.getDay());
      const end = new Date(year, 11, 31);
      end.setDate(end.getDate() + (6 - end.getDay()));

      const d = new Date(start);
      let weeks = '';
      let firstMonthLabeled = false;

      while (d <= end) {
        let label = '';
        let cells = '';
        for (let i = 0; i < 7; i++) {
          const key = dateUtils.toLocalKey(d);
          const inYear = d.getFullYear() === year;
          const on = done.has(key);
          if (inYear && d.getDate() === 1) {
            if (!firstMonthLabeled && d.getMonth() === 0) {
              label = `Jan ${year}`;
              firstMonthLabeled = true;
            } else {
              label = months[d.getMonth()];
            }
          }
          if (!inYear && !on) {
            cells += `<div class="hm-cell hm-out" title="${key}">${d.getDate()}</div>`;
          } else {
            const isToday = key === todayKey;
            const isFuture = d > today;
            const cls = [
              'hm-cell',
              on ? 'hm-on' : '',
              isToday ? 'hm-today' : '',
              isFuture ? 'hm-future' : '',
            ].filter(Boolean).join(' ');
            const style = on ? ` style="background:${color}"` : '';
            cells += `<div class="${cls}"${style} data-date="${key}" title="${key}">${d.getDate()}</div>`;
          }
          d.setDate(d.getDate() + 1);
        }
        weeks += `<div class="hm-week"><div class="hm-month">${label}</div>${cells}</div>`;
      }

      const days = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'].map((n) => `<div>${n}</div>`).join('');
      ui.heatmapContainer.innerHTML = `<div class="hm"><div class="hm-scroll">${weeks}</div><div class="hm-days"><div></div>${days}</div></div>`;

      const scrollToToday = () => {
        const scroll = ui.heatmapContainer.querySelector('.hm-scroll');
        const todayWeek = scroll?.querySelector('.hm-today')?.closest('.hm-week');
        if (scroll && todayWeek) {
          const target = todayWeek.offsetLeft - (scroll.clientWidth / 2) + (todayWeek.offsetWidth / 2);
          scroll.scrollLeft = Math.max(0, target);
        }
      };

      requestAnimationFrame(scrollToToday);

    },

    showHabitDetail(habit) {
      const streaks = habitsService.calculateStreaks(habit);
      ui.habitDetailView.dataset.activeHabitId = habit.id;
      ui.habitDetailTitle.textContent = habit.name;
      ui.currentStreakValue.textContent = streaks.current;
      ui.bestStreakValue.textContent = streaks.best;
      ui.habitDetailNotes.textContent = habit.notes || 'Tidak ada catatan.';
      this.renderHeatmap(habit);
      this.showOverlay(ui.habitDetailView);
    },

    refreshAllViews() {
      this.renderNotes(ui.searchInput ? ui.searchInput.value : '');
      this.renderArchivedNotes();
      this.renderHabitsPage();
      this.renderCalendar();
      this.renderAgenda(state.selectedAgendaDate);
    },

    initTrakteer() {
      if (!ui.trakteerMount) return;
      const fallbackLink = document.createElement('a');
      fallbackLink.href = 'https://trakteer.id/Tayeon';
      fallbackLink.target = '_blank';
      fallbackLink.rel = 'noopener noreferrer';
      fallbackLink.className = 'trakteer-fallback-link';
      fallbackLink.textContent = 'Dukung di Trakteer';

      if (typeof trbtn !== 'undefined' && typeof trbtn.init === 'function' && typeof trbtn.draw === 'function') {
        try {
          const id = trbtn.init(
            'Belikan saya Eskrim 😋',
            '#be1e2d',
            'https://trakteer.id/Tayeon',
            'https://trakteer.id/images/mix/ice-cream.png',
            '40'
          );
          const container = document.createElement('div');
          container.id = `trbtn-${id}`;
          ui.trakteerMount.appendChild(container);
          trbtn.draw(id);
          return;
        } catch (err) {
          console.warn('Trakteer widget fallback:', err);
        }
      }
      ui.trakteerMount.appendChild(fallbackLink);
    },
  };

  // =================================================================
  // EVENT HANDLERS
  // =================================================================
  async function handleSaveNoteAndBack() {
    const title = ui.noteTitleInput.value.trim();
    let content = null;

    if (state.isEditingNote && editorInstance && typeof editorInstance.save === 'function') {
      try {
        content = await editorInstance.save();
      } catch (err) {
        console.error('Gagal menyimpan Editor.js:', err);
      }
    }

    notesService.saveNote(title, content);
    const goArchive = state.returnToArchiveAfterEditor;
    state.returnToArchiveAfterEditor = false;
    uiManager.closeNoteEditor();

    if (goArchive) {
      uiManager.navigateToPage('archive');
    } else {
      uiManager.navigateToPage('notes');
    }
  }

  function handleNotePressStart(e) {
    const item = e.target.closest('li');
    if (!item || e.target.closest('button')) return;
    const noteId = item.dataset.id;
    state.isLongPress = false;
    clearTimeout(state.longPressTimer);
    state.longPressTimer = setTimeout(() => {
      state.isLongPress = true;
      notesService.togglePin(noteId);
      uiManager.renderNotes(ui.searchInput ? ui.searchInput.value : '');
      uiManager.showToast('Status pin diperbarui.');
    }, 520);
  }

  function handleNotePressEnd() {
    clearTimeout(state.longPressTimer);
    setTimeout(() => {
      state.isLongPress = false;
    }, 50);
  }

  function handleReminderContainerClick(e) {
    const target = e.target.closest('[data-action]');
    if (!target) return;
    const action = target.dataset.action;

    if (action === 'to-calendar') {
      openPhoneCalendar();
    } else if (action === 'add-reminder' || action === 'edit-reminder') {
      uiManager.toggleReminderPicker(true);
    } else if (action === 'remove-reminder') {
      notesService.setReminder(null);
      const note = state.currentNoteId ? notesService.getNoteById(state.currentNoteId) : null;
      uiManager.renderReminderUI(note);
      uiManager.renderCalendar();
      uiManager.showToast('Pengingat dihapus.');
    }
  }

  function openPhoneCalendar() {
    autoSave();
    const note = state.currentNoteId ? notesService.getNoteById(state.currentNoteId) : null;
    const start = new Date(note ? note.reminderTimestamp : state.tempReminderDate);
    const stamp = (d) => d.toISOString().replace(/[-:]|\.\d{3}/g, '');
    const query = new URLSearchParams({
      action: 'TEMPLATE',
      text: ui.noteTitleInput.value.trim() || 'Pengingat catatan',
      dates: `${stamp(start)}/${stamp(new Date(start.getTime() + 30 * 60000))}`,
    });
    const link = document.createElement('a');
    link.href = `https://calendar.google.com/calendar/render?${query}`;
    link.target = '_blank';
    link.rel = 'noopener';
    link.click();
  }

  function handleSaveReminder() {
    if (!state.tempReminderDate) {
      ui.pickerErrorMsg.textContent = 'Silakan pilih tanggal terlebih dahulu.';
      ui.pickerErrorMsg.style.display = 'block';
      return;
    }
    ui.pickerErrorMsg.style.display = 'none';

    const [hh, mm] = (ui.reminderTimeInput.value || '09:00').split(':').map(Number);
    const chosen = new Date(state.tempReminderDate);
    chosen.setHours(hh || 0, mm || 0, 0, 0);

    notesService.setReminder(chosen);
    const note = state.currentNoteId ? notesService.getNoteById(state.currentNoteId) : null;
    uiManager.renderReminderUI(note);
    uiManager.renderCalendar();
    uiManager.renderAgenda(state.selectedAgendaDate);
    uiManager.toggleReminderPicker(false);
    uiManager.showToast('Pengingat tersimpan.');
  }

  function handleSaveHabit() {
    const name = ui.addHabitNameInput.value.trim();
    const color = ui.colorPicker.querySelector('.active')?.dataset.color || '#b4532a';
    const type = document.querySelector('input[name="habit-type"]:checked')?.value || 'yesno';
    const unit = ui.addHabitUnitInput.value.trim();
    const notes = ui.addHabitNotesTextarea.value.trim();

    if (!name) {
      uiManager.showToast('Nama kebiasaan tidak boleh kosong.');
      return;
    }
    if (type === 'quantifiable' && !unit) {
      uiManager.showToast('Satuan kebiasaan wajib diisi.');
      return;
    }

    habitsService.saveHabit({
      name,
      color,
      type,
      unit: type === 'quantifiable' ? unit : null,
      notes,
    });

    uiManager.hideOverlay(ui.addHabitView);
    uiManager.renderHabitsPage();
    uiManager.showToast('Kebiasaan tersimpan.');
  }

  function handleHabitGridClick(e) {
    const nameCell = e.target.closest('.grid-habit-name');
    if (nameCell) {
      const habit = habitsService.getHabitById(nameCell.dataset.id);
      if (habit) uiManager.showHabitDetail(habit);
      return;
    }

    const dataCell = e.target.closest('.grid-data-cell');
    if (!dataCell || dataCell.classList.contains('future')) return;

    const habit = habitsService.getHabitById(dataCell.dataset.id);
    if (!habit) return;

    const [y, m, d] = dataCell.dataset.date.split('-').map(Number);
    const dateObj = new Date(y, m - 1, d);
    const entry = (habit.history || []).find((h) => dateUtils.toLocalKey(h.date) === dataCell.dataset.date);
    const save = (value) => {
      habitsService.updateHistory(habit, dateObj, value);
      uiManager.renderHabitsGrid();
    };

    if (habit.type === 'yesno') save(entry && entry.value === 1 ? null : 1);
    else askAmount(habit, entry ? entry.value : '', save);
  }

  function askAmount(habit, current, save) {
    const dialog = document.createElement('dialog');
    dialog.className = 'amount-dialog';
    dialog.innerHTML = `<p>${escapeHtml(habit.name)} (${escapeHtml(habit.unit || 'jumlah')})</p>
      <input type="number" inputmode="decimal" min="0" step="any" value="${escapeHtml(current)}">
      <div><button type="button" data-act="cancel">Batal</button><button type="button" data-act="ok">Simpan</button></div>`;
    dialog.addEventListener('click', (e) => {
      const act = e.target.dataset.act;
      if (!act) return;
      const raw = dialog.querySelector('input').value;
      if (act === 'ok') {
        const num = Number(raw);
        if (num < 0 || Number.isNaN(num)) return uiManager.showToast('Masukkan angka valid.');
        save(num > 0 ? num : null);
      }
      dialog.close();
    });
    dialog.addEventListener('close', () => dialog.remove());
    document.body.appendChild(dialog);
    dialog.showModal();
    dialog.querySelector('input').focus();
  }

  function setupEventListeners() {
    ui.navButtons.forEach((btn) => {
      if (btn.dataset.page) {
        btn.addEventListener('click', () => uiManager.navigateToPage(btn.dataset.page));
      }
    });

    ui.mainAddButton.addEventListener('click', () => uiManager.toggleMenu(true));
    ui.addMenuOverlay.addEventListener('click', () => uiManager.toggleMenu(false));
    ui.addMenuNoteBtn.addEventListener('click', () => {
      uiManager.toggleMenu(false);
      state.returnToArchiveAfterEditor = false;
      uiManager.openNoteEditor(null, { startInEdit: true });
    });
    ui.addMenuHabitBtn.addEventListener('click', () => {
      uiManager.toggleMenu(false);
      uiManager.openAddHabitView(null);
    });

    ui.archiveViewBtn?.addEventListener('click', () => {
      
      uiManager.navigateToPage('archive');
    });
    ui.backFromArchiveBtn?.addEventListener('click', () => {
      uiManager.navigateToPage('notes');
    });

    ui.searchInput?.addEventListener('input', (e) => uiManager.renderNotes(e.target.value));
    ui.notesList?.addEventListener('mousedown', handleNotePressStart);
    ui.notesList?.addEventListener('mouseup', handleNotePressEnd);
    ui.notesList?.addEventListener('mouseleave', handleNotePressEnd);
    ui.notesList?.addEventListener('touchstart', handleNotePressStart, { passive: true });
    ui.notesList?.addEventListener('touchmove', handleNotePressEnd, { passive: true });
    ui.notesList?.addEventListener('touchend', handleNotePressEnd);

    ui.backButton?.addEventListener('click', handleSaveNoteAndBack);
    ui.editNoteButton?.addEventListener('click', () => {
      const note = state.currentNoteId ? notesService.getNoteById(state.currentNoteId) : null;
      if (!note) return;
      state.isEditingNote = true;
      ui.noteTitleInput.readOnly = false;
      ui.editNoteButton.classList.add('hidden');
      uiManager.renderReminderUI(note);
      uiManager.mountEditor(note.content, true);
    });

    ui.noteContentEditor?.addEventListener('click', (e) => {
      const checkbox = e.target.closest('.readonly-checkbox');
      if (!checkbox || !state.currentNoteId) return;
      const note = notesService.getNoteById(state.currentNoteId);
      const bIdx = Number(checkbox.dataset.blockIndex);
      const iIdx = Number(checkbox.dataset.itemIndex);
      const item = note?.content?.blocks?.[bIdx]?.data?.items?.[iIdx];
      if (!item) return;

      item.checked = checkbox.checked;
      note.updatedAt = new Date().toISOString();
      storageService.saveData();
      checkbox.closest('.checklist-item-readonly')?.classList.toggle('checked', checkbox.checked);
      uiManager.renderNotes(ui.searchInput ? ui.searchInput.value : '');
    });

    ui.reminderContainer?.addEventListener('click', handleReminderContainerClick);
    ui.cancelReminderBtn?.addEventListener('click', () => uiManager.toggleReminderPicker(false));
    ui.saveReminderBtn?.addEventListener('click', handleSaveReminder);
    ui.openCalendarBtn?.addEventListener('click', () => uiManager.switchToPickerView('calendar'));
    ui.pickerPrevMonthBtn?.addEventListener('click', () => {
      state.pickerCalendarDate.setDate(1);
      state.pickerCalendarDate.setMonth(state.pickerCalendarDate.getMonth() - 1);
      uiManager.renderPickerCalendar();
    });
    ui.pickerNextMonthBtn?.addEventListener('click', () => {
      state.pickerCalendarDate.setDate(1);
      state.pickerCalendarDate.setMonth(state.pickerCalendarDate.getMonth() + 1);
      uiManager.renderPickerCalendar();
    });
    ui.pickerCalendarGrid?.addEventListener('click', (e) => {
      const dayCell = e.target.closest('.calendar-day[data-day]');
      if (!dayCell) return;
      const day = Number(dayCell.dataset.day);
      state.tempReminderDate = new Date(
        state.pickerCalendarDate.getFullYear(),
        state.pickerCalendarDate.getMonth(),
        day
      );
      uiManager.renderPickerCalendar();
    });
    ui.confirmDateBtn?.addEventListener('click', () => {
      uiManager.updateReminderDateDisplay();
      uiManager.switchToPickerView('initial');
    });

    ui.prevMonthBtn?.addEventListener('click', () => {
      state.calendarDate.setDate(1);
      state.calendarDate.setMonth(state.calendarDate.getMonth() - 1);
      uiManager.renderCalendar();
    });
    ui.nextMonthBtn?.addEventListener('click', () => {
      state.calendarDate.setDate(1);
      state.calendarDate.setMonth(state.calendarDate.getMonth() + 1);
      uiManager.renderCalendar();
    });
    ui.monthYearDisplay?.addEventListener('click', () => uiManager.toggleDatePicker(true));
    ui.calendarGrid?.addEventListener('click', (e) => {
      const cell = e.target.closest('.calendar-day[data-date]');
      if (!cell) return;
      const [y, m, d] = cell.dataset.date.split('-').map(Number);
      state.selectedAgendaDate = new Date(y, m - 1, d);
      uiManager.renderCalendar();
      uiManager.renderAgenda(state.selectedAgendaDate);
    });
    ui.agendaList?.addEventListener('click', (e) => {
      const btn = e.target.closest('.agenda-read-more');
      if (!btn) return;
      const note = notesService.getNoteById(btn.dataset.id);
      if (note) {
        state.returnToArchiveAfterEditor = Boolean(note.isArchived);
        uiManager.openNoteEditor(note, { startInEdit: false });
      }
    });

    ui.datePickerModal?.addEventListener('click', (e) => {
      if (e.target.id === 'cancel-picker-btn' || e.target.classList.contains('modal-overlay')) {
        uiManager.toggleDatePicker(false);
        return;
      }
      const scrollItem = e.target.closest('.scroll-item');
      if (scrollItem) {
        scrollItem.parentElement.querySelectorAll('.selected').forEach((el) => el.classList.remove('selected'));
        scrollItem.classList.add('selected');
        return;
      }
      if (e.target.id === 'select-picker-btn') {
        const mEl = document.querySelector('#month-scroller .selected');
        const yEl = document.querySelector('#year-scroller .selected');
        if (!mEl || !yEl) return;
        const month = Number(mEl.dataset.month);
        const year = Number(yEl.dataset.year);
        state.calendarDate = new Date(year, month, 1);
        state.selectedAgendaDate = new Date(year, month, 1);
        uiManager.renderCalendar();
        uiManager.renderAgenda(state.selectedAgendaDate);
        uiManager.toggleDatePicker(false);
      }
    });

    ui.addHabitInitialBtn?.addEventListener('click', () => uiManager.openAddHabitView(null));
    ui.backFromAddHabitBtn?.addEventListener('click', () => uiManager.hideOverlay(ui.addHabitView));
    ui.saveHabitBtn?.addEventListener('click', handleSaveHabit);
    ui.colorPicker?.addEventListener('click', (e) => {
      const option = e.target.closest('.color-option');
      if (!option) return;
      ui.colorPicker.querySelectorAll('.color-option').forEach((el) => el.classList.remove('active'));
      option.classList.add('active');
    });
    ui.habitTypeRadios.forEach((radio) => {
      radio.addEventListener('change', (e) => {
        ui.quantOptions.classList.toggle('hidden', e.target.value !== 'quantifiable');
      });
    });

    ui.habitsGridContainer?.addEventListener('click', handleHabitGridClick);
    ui.backFromHabitDetailBtn?.addEventListener('click', () => uiManager.hideOverlay(ui.habitDetailView));
    ui.editHabitBtn?.addEventListener('click', () => {
      const habit = habitsService.getHabitById(ui.habitDetailView.dataset.activeHabitId);
      if (habit) {
        uiManager.hideOverlay(ui.habitDetailView);
        uiManager.openAddHabitView(habit);
      }
    });
    ui.deleteHabitBtn?.addEventListener('click', () => {
      const habitId = ui.habitDetailView.dataset.activeHabitId;
      if (habitId && confirm('Hapus kebiasaan ini secara permanen?')) {
        habitsService.deleteHabit(habitId);
        uiManager.hideOverlay(ui.habitDetailView);
        uiManager.renderHabitsPage();
        uiManager.showToast('Kebiasaan dihapus.');
      }
    });

    ui.themeToggleSettings?.addEventListener('click', () => {
      const next = document.body.classList.contains('light-mode') ? 'dark' : 'light';
      uiManager.applyTheme(next);
    });
    ui.exportDataBtn?.addEventListener('click', () => storageService.exportData());
    ui.importDataBtn?.addEventListener('click', () => ui.importFileInput?.click());
    ui.importFileInput?.addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      storageService.importData(file);
      e.target.value = '';
    });
  }

  // =================================================================
  // INITIALIZATION
  // =================================================================
  storageService.loadData();
  
  setupEventListeners();
  setupEditor();

  const savedTheme = localStorage.getItem('theme') || 'light';
  uiManager.applyTheme(savedTheme);
  uiManager.refreshAllViews();
  storageService.autoBackup();
  uiManager.initTrakteer();
  uiManager.navigateToPage('notes');
});

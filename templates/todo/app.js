(function () {
  'use strict';

  var KEY = 'pf-todo-v1';
  var MAX_TASKS = 500;
  var tasks = [];
  var filter = 'all';
  var editingId = null;
  var storageOk = true;
  var undoEntry = null, undoTimer = null;

  function $(sel) { return document.querySelector(sel); }
  function newId() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
  function isTask(t) {
    return t && typeof t.id === 'string' && typeof t.text === 'string' && typeof t.done === 'boolean';
  }

  function load() {
    try {
      var raw = window.localStorage.getItem(KEY);
      if (!raw) return [];
      var data = JSON.parse(raw);
      return Array.isArray(data) ? data.filter(isTask).slice(0, MAX_TASKS) : [];
    } catch (e) {
      storageOk = false;
      return [];
    }
  }
  function save() {
    try {
      window.localStorage.setItem(KEY, JSON.stringify(tasks));
    } catch (e) {
      storageOk = false;
    }
    renderNote();
  }

  function note(text, withUndo) {
    undoEntry = withUndo || null;
    $('#noteText').textContent = text;
    $('#undo').hidden = !withUndo;
    $('#note').hidden = false;
    clearTimeout(undoTimer);
    undoTimer = setTimeout(function () { if (!storageOk) return; $('#note').hidden = true; undoEntry = null; }, 6000);
  }
  function renderNote() {
    if (!storageOk) {
      $('#note').className = 'note warn';
      $('#note').hidden = false;
      $('#noteText').textContent = 'Storage is blocked here, so tasks last only until you reload.';
      $('#undo').hidden = true;
    } else if (!undoEntry) {
      $('#note').className = 'note';
      $('#note').hidden = true;
    }
  }

  function add(raw) {
    var text = String(raw || '').replace(/\s+/g, ' ').trim();
    if (!text) return false;
    if (tasks.length >= MAX_TASKS) { note('The list is full. Clear completed tasks to add more.'); return false; }
    tasks.unshift({ id: newId(), text: text.slice(0, 200), done: false, created: Date.now() });
    save();
    render();
    return true;
  }
  function toggle(id) {
    tasks.forEach(function (t) { if (t.id === id) t.done = !t.done; });
    save();
    render();
  }
  function remove(id) {
    var index = -1, removed = null;
    tasks.forEach(function (t, i) { if (t.id === id) { index = i; removed = t; } });
    if (index < 0) return;
    tasks.splice(index, 1);
    save();
    render();
    note('Deleted “' + removed.text.slice(0, 40) + '”.', { task: removed, index: index });
  }
  function undo() {
    if (!undoEntry) return;
    var entry = undoEntry;
    tasks.splice(Math.min(entry.index, tasks.length), 0, entry.task);
    undoEntry = null;
    $('#note').hidden = true;
    save();
    render();
  }
  function clearDone() {
    var before = tasks.length;
    tasks = tasks.filter(function (t) { return !t.done; });
    if (tasks.length !== before) { save(); render(); }
  }
  function commitEdit(id, value) {
    editingId = null;
    var text = String(value || '').replace(/\s+/g, ' ').trim();
    if (text) {
      tasks.forEach(function (t) { if (t.id === id) t.text = text.slice(0, 200); });
      save();
    }
    render();
  }

  function itemEl(t) {
    var li = document.createElement('li');
    li.className = 'item' + (t.done ? ' done' : '');
    li.setAttribute('data-id', t.id);

    if (editingId === t.id) {
      var input = document.createElement('input');
      input.type = 'text';
      input.className = 'edit-input';
      input.maxLength = 200;
      input.value = t.text;
      input.setAttribute('aria-label', 'Edit task');
      input.setAttribute('data-edit', t.id);
      li.appendChild(input);
      setTimeout(function () { input.focus(); input.select(); }, 0);
      return li;
    }

    var check = document.createElement('button');
    check.type = 'button';
    check.className = 'check';
    check.setAttribute('role', 'checkbox');
    check.setAttribute('aria-checked', t.done ? 'true' : 'false');
    check.setAttribute('aria-label', 'Mark “' + t.text.slice(0, 60) + '” ' + (t.done ? 'not done' : 'done'));
    check.setAttribute('data-act', 'toggle');
    check.setAttribute('data-id', t.id);

    var label = document.createElement('span');
    label.className = 'label';
    label.textContent = t.text;
    label.setAttribute('data-act', 'edit');
    label.setAttribute('data-id', t.id);
    label.title = 'Tap to edit';

    var edit = document.createElement('button');
    edit.type = 'button';
    edit.className = 'icon';
    edit.textContent = 'Edit';
    edit.setAttribute('data-act', 'edit');
    edit.setAttribute('data-id', t.id);

    var del = document.createElement('button');
    del.type = 'button';
    del.className = 'icon bad';
    del.textContent = 'Delete';
    del.setAttribute('data-act', 'delete');
    del.setAttribute('data-id', t.id);

    li.appendChild(check);
    li.appendChild(label);
    li.appendChild(edit);
    li.appendChild(del);
    return li;
  }

  function render() {
    var list = $('#list');
    list.innerHTML = '';
    var shown = tasks.filter(function (t) {
      if (filter === 'done') return t.done;
      if (filter === 'active') return !t.done;
      return true;
    });
    shown.forEach(function (t) { list.appendChild(itemEl(t)); });

    var left = tasks.filter(function (t) { return !t.done; }).length;
    var doneCount = tasks.length - left;
    $('#summary').textContent = tasks.length ? (left + ' of ' + tasks.length + ' left · ' + doneCount + ' done') : 'Nothing yet. Add your first task above.';
    $('#left').textContent = left + ' item' + (left === 1 ? '' : 's') + ' left';
    $('#clearDone').disabled = doneCount === 0;

    var empty = $('#empty');
    empty.hidden = shown.length > 0;
    empty.textContent = tasks.length ? 'Nothing in this view.' : 'No tasks yet. Add one to get started.';

    document.querySelectorAll('.chip').forEach(function (c) {
      c.setAttribute('aria-pressed', c.getAttribute('data-filter') === filter ? 'true' : 'false');
    });
  }

  function init() {
    tasks = load();
    render();
    renderNote();

    // Preview frames are sandboxed without allow-forms, so the browser blocks
    // implicit and button-driven form submission. Enter and the Add button are
    // therefore handled directly; the submit listener only catches anything else.
    function addFromInput() {
      var input = $('#newTask');
      if (add(input.value)) input.value = '';
      input.focus();
    }
    $('#addForm').addEventListener('submit', function (e) {
      e.preventDefault();
      addFromInput();
    });
    $('#addBtn').addEventListener('click', addFromInput);
    $('#newTask').addEventListener('keydown', function (e) {
      if (e.isComposing) return;
      if (e.key === 'Enter') { e.preventDefault(); addFromInput(); }
      else if (e.key === 'Escape') e.target.value = '';
    });
    document.querySelectorAll('.chip').forEach(function (c) {
      c.addEventListener('click', function () {
        filter = c.getAttribute('data-filter');
        render();
      });
    });

    var list = $('#list');
    list.addEventListener('click', function (e) {
      var target = e.target.closest('[data-act]');
      if (!target) return;
      var id = target.getAttribute('data-id');
      var act = target.getAttribute('data-act');
      if (act === 'toggle') toggle(id);
      else if (act === 'delete') remove(id);
      else if (act === 'edit') { editingId = id; render(); }
    });
    list.addEventListener('dblclick', function (e) {
      var label = e.target.closest('.label');
      if (label) { editingId = label.getAttribute('data-id'); render(); }
    });
    list.addEventListener('keydown', function (e) {
      if (!e.target.matches('[data-edit]')) return;
      var id = e.target.getAttribute('data-edit');
      if (e.key === 'Enter') { e.preventDefault(); commitEdit(id, e.target.value); }
      else if (e.key === 'Escape') { e.preventDefault(); editingId = null; render(); }
    });
    list.addEventListener('focusout', function (e) {
      if (!e.target.matches || !e.target.matches('[data-edit]')) return;
      if (editingId === e.target.getAttribute('data-edit')) commitEdit(e.target.getAttribute('data-edit'), e.target.value);
    });

    $('#clearDone').addEventListener('click', clearDone);
    $('#undo').addEventListener('click', undo);
    document.addEventListener('keydown', function (e) {
      if (e.key === '/' && document.activeElement && document.activeElement.tagName !== 'INPUT') {
        e.preventDefault();
        $('#newTask').focus();
      }
    });
  }

  init();
})();

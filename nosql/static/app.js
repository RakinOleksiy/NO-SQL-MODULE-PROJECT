/**
 * MongoControl - Клієнтська логіка веб-панелі керування MongoDB
 * Оновлено: додано вкладки, керування індексами, аналізатор схеми, імпорт/експорт та табличний вигляд
 */

// Глобальний стан застосунку
const state = {
    isConnected: false,
    activeDb: null,
    activeCollection: null,
    activeTab: 'tab-documents',
    viewMode: 'cards',      // 'cards' | 'table'
    filterMode: 'json',      // 'json' | 'visual'
    currentDocuments: []     // Масив завантажених документів
};

// Змінні для видалення індексу
let indexNameToDelete = null;
// Змінна для видалення документа
let documentIdToDelete = null;

// Загальна функція для виклику REST API
async function apiCall(url, method = 'GET', body = null) {
    const options = {
        method,
        headers: {
            'Content-Type': 'application/json'
        }
    };
    if (body) {
        options.body = JSON.stringify(body);
    }
    const response = await fetch(url, options);
    return await response.json();
}

// Ініціалізація сторінки та подій
document.addEventListener('DOMContentLoaded', () => {
    checkConnectionStatus();
    setupEventListeners();
});

// Перевірка стану підключення
async function checkConnectionStatus() {
    try {
        const data = await apiCall('/api/status');
        if (data.connected) {
            setConnectedState(data.uri);
        } else {
            setDisconnectedState();
        }
    } catch (e) {
        showToast('Помилка перевірки статусу підключення', 'error');
        setDisconnectedState();
    }
}

// Встановлення візуального стану підключення
function setConnectedState(uri) {
    state.isConnected = true;
    document.getElementById('connect-screen').classList.remove('active');
    document.getElementById('app-layout').classList.add('active');
    document.getElementById('active-uri').textContent = uri;
    document.getElementById('active-uri').title = uri;
    fetchDatabases();
}

// Встановлення візуального стану відключення
function setDisconnectedState() {
    state.isConnected = false;
    document.getElementById('connect-screen').classList.add('active');
    document.getElementById('app-layout').classList.remove('active');
    state.activeDb = null;
    state.activeCollection = null;
    updateBreadcrumbs();
    resetActiveState();
}

// Повернення інтерфейсу до нульового вибору
function resetActiveState() {
    document.getElementById('active-state').classList.add('hidden');
    document.getElementById('no-selection-state').classList.remove('hidden');
    document.getElementById('btn-add-collection').disabled = true;
    document.getElementById('collections-list').innerHTML = '<li class="info-placeholder">Виберіть базу даних</li>';
}

// Setup Event Listeners
function setupEventListeners() {
    // Підключення
    document.getElementById('btn-connect').addEventListener('click', handleConnect);
    document.getElementById('connection-uri').addEventListener('keypress', (e) => {
        if (e.key === 'Enter') handleConnect();
    });

    // Відключення
    document.getElementById('btn-disconnect').addEventListener('click', handleDisconnect);

    // Оновлення списку БД
    document.getElementById('btn-refresh-dbs').addEventListener('click', fetchDatabases);

    // Створення бази даних / колекції
    document.getElementById('btn-add-collection').addEventListener('click', () => {
        openModal('modal-create-collection');
    });
    document.getElementById('btn-confirm-create-collection').addEventListener('click', handleCreateCollection);

    // Пошук та фільтрація
    document.getElementById('btn-search').addEventListener('click', () => {
        if (state.filterMode === 'visual') {
            const jsonFilter = generateFilterFromBuilder();
            document.getElementById('filter-query').value = jsonFilter;
        }
        fetchDocuments();
    });
    document.getElementById('btn-reset-filter').addEventListener('click', () => {
        document.getElementById('filter-query').value = '{}';
        if (state.filterMode === 'visual') {
            document.getElementById('builder-rows-container').innerHTML = '';
            addBuilderRow();
        }
        fetchDocuments();
    });

    // Швидкі фільтри (Chips)
    document.querySelectorAll('.filter-chips-group .chip').forEach(chip => {
        chip.addEventListener('click', (e) => {
            document.getElementById('filter-query').value = e.target.dataset.filter;
            // Якщо активовано режим конструктора, переключити на JSON
            if (state.filterMode === 'visual') {
                switchFilterMode('json');
            }
            fetchDocuments();
        });
    });

    // Додавання демо-бази
    document.getElementById('btn-seed-db').addEventListener('click', handleSeedDB);

    // Вкладки (Tabs)
    document.querySelectorAll('.tab-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            const targetTab = e.currentTarget.dataset.tab;
            switchTab(targetTab);
        });
    });

    // Світч режиму фільтрації
    document.getElementById('btn-filter-json').addEventListener('click', () => switchFilterMode('json'));
    document.getElementById('btn-filter-visual').addEventListener('click', () => switchFilterMode('visual'));

    // Додати умову у конструктор запитів
    document.getElementById('btn-builder-add-row').addEventListener('click', () => addBuilderRow());

    // Перемикач режимів перегляду документів (Картки / Таблиця)
    document.getElementById('btn-view-cards').addEventListener('click', () => switchViewMode('cards'));
    document.getElementById('btn-view-table').addEventListener('click', () => switchViewMode('table'));

    // Імпорт та експорт
    document.getElementById('btn-export').addEventListener('click', exportDocuments);
    document.getElementById('input-import-file').addEventListener('change', handleImportFile);

    // Створення документів
    document.getElementById('btn-add-doc-modal').addEventListener('click', () => {
        document.getElementById('new-doc-json').value = '{\n    \n}';
        openModal('modal-add-doc');
    });
    document.getElementById('btn-confirm-add-doc').addEventListener('click', handleInsertOne);

    document.getElementById('btn-add-many-modal').addEventListener('click', () => {
        document.getElementById('new-docs-json').value = '[\n    {\n        \n    }\n]';
        openModal('modal-add-many');
    });
    document.getElementById('btn-confirm-add-many').addEventListener('click', handleInsertMany);

    // Модальне вікно оновлення документа
    document.getElementById('btn-confirm-edit-doc').addEventListener('click', handleUpdateOne);

    // Модальне вікно видалення документа
    document.getElementById('btn-confirm-delete-doc').addEventListener('click', handleDeleteOne);

    // Видалення групи документів
    document.getElementById('btn-delete-many-modal').addEventListener('click', () => {
        const filter = document.getElementById('filter-query').value.trim() || '{}';
        document.getElementById('delete-many-filter-preview').textContent = filter;
        if (filter === '{}') {
            document.getElementById('delete-all-warning').classList.remove('hidden');
            document.getElementById('confirm-delete-all').checked = false;
        } else {
            document.getElementById('delete-all-warning').classList.add('hidden');
        }
        openModal('modal-delete-many');
    });
    document.getElementById('btn-confirm-delete-many').addEventListener('click', handleDeleteMany);

    // Створення та оновлення індексів
    document.getElementById('btn-refresh-indexes').addEventListener('click', fetchIndexes);
    document.getElementById('btn-confirm-create-index').addEventListener('click', handleCreateIndex);
    document.getElementById('btn-confirm-delete-index').addEventListener('click', handleDeleteIndex);

    // Аналіз схеми
    document.getElementById('btn-analyze-schema').addEventListener('click', fetchSchema);

    // Закриття модалок
    document.querySelectorAll('.close-modal').forEach(btn => {
        btn.addEventListener('click', (e) => {
            const modal = e.target.closest('.modal');
            if (modal) closeModal(modal.id);
        });
    });

    // Закриття модальних вікон кліком по бекдропу
    document.querySelectorAll('.modal').forEach(modal => {
        modal.addEventListener('click', (e) => {
            if (e.target === modal) {
                closeModal(modal.id);
            }
        });
    });

    // Explain запиту
    document.getElementById('btn-explain').addEventListener('click', () => {
        if (state.filterMode === 'visual') {
            const jsonFilter = generateFilterFromBuilder();
            document.getElementById('filter-query').value = jsonFilter;
        }
        handleExplainQuery();
    });

    // Виконання агрегацій
    document.getElementById('btn-run-aggregate').addEventListener('click', handleRunAggregation);
    document.getElementById('btn-reset-aggregate').addEventListener('click', handleResetAggregation);
    document.querySelectorAll('.btn-agg-template').forEach(btn => {
        btn.addEventListener('click', (e) => {
            const templateName = e.currentTarget.dataset.template;
            applyAggregationTemplate(templateName);
        });
    });
}

// Перемикання вкладок
function switchTab(tabId) {
    state.activeTab = tabId;
    
    // Оновлення кнопок вкладок
    document.querySelectorAll('.tab-btn').forEach(btn => {
        if (btn.dataset.tab === tabId) {
            btn.classList.add('active');
        } else {
            btn.classList.remove('active');
        }
    });

    // Оновлення панелей
    document.querySelectorAll('.tab-panel').forEach(panel => {
        if (panel.id === tabId) {
            panel.classList.add('active');
        } else {
            panel.classList.remove('active');
        }
    });

    // Автоматичне оновлення даних в залежності від вкладки
    if (tabId === 'tab-indexes') {
        fetchIndexes();
    } else if (tabId === 'tab-stats') {
        fetchCollectionStats();
        // Очистимо попередню схему
        document.getElementById('schema-table-tbody').innerHTML = `
            <tr>
                <td colspan="4" class="text-center text-muted">Натисніть кнопку "Аналізувати" для сканування структури документів.</td>
            </tr>
        `;
    } else if (tabId === 'tab-aggregate') {
        initAggregateTab();
    }
}

// Перемикання вигляду фільтра (JSON / Конструктор)
function switchFilterMode(mode) {
    state.filterMode = mode;
    
    const btnJson = document.getElementById('btn-filter-json');
    const btnVisual = document.getElementById('btn-filter-visual');
    const containerJson = document.getElementById('filter-json-container');
    const containerVisual = document.getElementById('filter-visual-container');

    if (mode === 'json') {
        btnJson.classList.add('active');
        btnVisual.classList.remove('active');
        containerJson.classList.remove('hidden');
        containerVisual.classList.add('hidden');
    } else {
        btnJson.classList.remove('active');
        btnVisual.classList.add('active');
        containerJson.classList.add('hidden');
        containerVisual.classList.remove('hidden');

        // Якщо конструктор порожній, додамо перший рядок умови
        const builderRows = document.getElementById('builder-rows-container');
        if (builderRows.children.length === 0) {
            addBuilderRow();
        }
    }
}

// Додавання рядка у візуальний конструктор запитів
function addBuilderRow(field = '', operator = '==', value = '') {
    const container = document.getElementById('builder-rows-container');
    
    const row = document.createElement('div');
    row.className = 'builder-row';
    
    row.innerHTML = `
        <input type="text" class="field-name" placeholder="Поле (напр. price)" value="${field}">
        <select class="field-operator">
            <option value="==" ${operator === '==' ? 'selected' : ''}>дорівнює (=)</option>
            <option value="!=" ${operator === '!=' ? 'selected' : ''}>не дорівнює (!=)</option>
            <option value=">" ${operator === '>' ? 'selected' : ''}>більше (&gt;)</option>
            <option value="<" ${operator === '<' ? 'selected' : ''}>менше (&lt;)</option>
            <option value=">=" ${operator === '>=' ? 'selected' : ''}>більше або дорівнює (&gt;=)</option>
            <option value="<=" ${operator === '<=' ? 'selected' : ''}>менше або дорівнює (&lt;=)</option>
            <option value="in" ${operator === 'in' ? 'selected' : ''}>міститься в масиві (in)</option>
            <option value="contains" ${operator === 'contains' ? 'selected' : ''}>містить рядок (contains)</option>
        </select>
        <input type="text" class="field-value" placeholder="Значення (напр. 25000 або true)" value="${value}">
        <button class="btn-remove-row" title="Видалити умову">
            <i class="fa-solid fa-xmark"></i>
        </button>
    `;
    
    // Обробник для видалення рядка
    row.querySelector('.btn-remove-row').addEventListener('click', () => {
        row.remove();
        if (container.children.length === 0) {
            addBuilderRow();
        }
    });
    
    container.appendChild(row);
}

// Генерація JSON-строки фільтра на основі конструктора
function generateFilterFromBuilder() {
    const rows = document.querySelectorAll('.builder-row');
    const query = {};
    
    rows.forEach(row => {
        const field = row.querySelector('.field-name').value.trim();
        const operator = row.querySelector('.field-operator').value;
        const valStr = row.querySelector('.field-value').value.trim();
        
        if (!field) return;

        // Валідація / Парсинг типу даних
        let parsedVal = valStr;
        try {
            if (valStr.startsWith('{') || valStr.startsWith('[')) {
                parsedVal = JSON.parse(valStr);
            } else if (valStr === 'true') {
                parsedVal = true;
            } else if (valStr === 'false') {
                parsedVal = false;
            } else if (valStr === 'null') {
                parsedVal = null;
            } else if (!isNaN(valStr) && valStr !== '') {
                parsedVal = Number(valStr);
            }
        } catch (e) {}

        // Формування операторів MongoDB
        if (operator === '==') {
            query[field] = parsedVal;
        } else if (operator === '!=') {
            query[field] = { '$ne': parsedVal };
        } else if (operator === '>') {
            query[field] = { '$gt': parsedVal };
        } else if (operator === '<') {
            query[field] = { '$lt': parsedVal };
        } else if (operator === '>=') {
            query[field] = { '$gte': parsedVal };
        } else if (operator === '<=') {
            query[field] = { '$lte': parsedVal };
        } else if (operator === 'in') {
            query[field] = { '$in': Array.isArray(parsedVal) ? parsedVal : [parsedVal] };
        } else if (operator === 'contains') {
            query[field] = { '$regex': valStr, '$options': 'i' };
        }
    });
    
    return JSON.stringify(query, null, 4);
}

// Перемикання режиму відображення документів (Cards / Table)
function switchViewMode(mode) {
    state.viewMode = mode;
    
    const btnCards = document.getElementById('btn-view-cards');
    const btnTable = document.getElementById('btn-view-table');
    const containerCards = document.getElementById('documents-container');
    const containerTable = document.getElementById('documents-table-container');

    if (mode === 'cards') {
        btnCards.classList.add('active');
        btnTable.classList.remove('active');
        containerCards.classList.remove('hidden');
        containerTable.classList.add('hidden');
        renderDocumentsCards(state.currentDocuments);
    } else {
        btnCards.classList.remove('active');
        btnTable.classList.add('active');
        containerCards.classList.add('hidden');
        containerTable.classList.remove('hidden');
        renderDocumentsTable(state.currentDocuments);
    }
}

// Експорт документів у файл
async function exportDocuments() {
    if (!state.activeDb || !state.activeCollection) {
        showToast('Спочатку виберіть колекцію', 'warning');
        return;
    }
    
    const filter = document.getElementById('filter-query').value.trim() || '{}';
    
    try {
        const res = await apiCall('/api/documents/export', 'POST', {
            db: state.activeDb,
            collection: state.activeCollection,
            filter: filter
        });
        
        if (res.success) {
            const blob = new Blob([res.content], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = res.filename;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            URL.revokeObjectURL(url);
            showToast('Експорт документів завершено!', 'success');
        } else {
            showToast(res.message, 'error');
        }
    } catch (e) {
        showToast('Помилка під час експорту: ' + e.message, 'error');
    }
}

// Імпорт документів з файлу
function handleImportFile(event) {
    if (!state.activeDb || !state.activeCollection) {
        showToast('Спочатку виберіть колекцію для імпорту', 'warning');
        event.target.value = '';
        return;
    }
    
    const file = event.target.files[0];
    if (!file) return;
    
    const reader = new FileReader();
    reader.onload = async function(e) {
        const content = e.target.result;
        try {
            // Перевірка на валідність JSON
            JSON.parse(content);
            
            showToast('Завантаження та імпорт документів...', 'info');
            
            const res = await apiCall('/api/documents/import', 'POST', {
                db: state.activeDb,
                collection: state.activeCollection,
                documents: content
            });
            
            if (res.success) {
                showToast(res.message, 'success');
                fetchDocuments(); // Перезавантажити список документів
                
                // Якщо відкрита вкладка статистики, оновити її
                if (state.activeTab === 'tab-stats') {
                    fetchCollectionStats();
                }
            } else {
                showToast(res.message, 'error');
            }
        } catch (err) {
            showToast('Помилка: файл має містити коректний JSON-об\'єкт або масив.', 'error');
        }
    };
    reader.readAsText(file);
    event.target.value = ''; // Скинути значення input
}

// Підключення до бази даних
async function handleConnect() {
    const uri = document.getElementById('connection-uri').value.trim();
    const btn = document.getElementById('btn-connect');
    
    btn.disabled = true;
    btn.querySelector('.btn-text').textContent = 'Підключення...';
    
    try {
        const data = await apiCall('/api/connect', 'POST', { uri });
        if (data.success) {
            showToast(data.message, 'success');
            setConnectedState(data.uri);
        } else {
            showToast(data.message, 'error');
            setDisconnectedState();
        }
    } catch (e) {
        showToast('Не вдалося підключитися до сервера: ' + e.message, 'error');
        setDisconnectedState();
    } finally {
        btn.disabled = false;
        btn.querySelector('.btn-text').textContent = 'Підклютися';
    }
}

// Розірвання з'єднання
async function handleDisconnect() {
    try {
        const data = await apiCall('/api/disconnect', 'POST');
        if (data.success) {
            showToast(data.message, 'info');
            setDisconnectedState();
        }
    } catch (e) {
        showToast('Помилка при відключенні: ' + e.message, 'error');
    }
}

// Отримання баз даних
async function fetchDatabases() {
    const list = document.getElementById('databases-list');
    list.innerHTML = '<li class="loading-placeholder"><i class="fa-solid fa-spinner fa-spin"></i> Завантаження...</li>';
    
    try {
        const data = await apiCall('/api/databases');
        if (data.success) {
            list.innerHTML = '';
            if (data.databases.length === 0) {
                list.innerHTML = '<li class="info-placeholder">Баз даних немає</li>';
                return;
            }
            data.databases.sort().forEach(dbName => {
                const li = document.createElement('li');
                li.innerHTML = `<i class="fa-solid fa-folder"></i> <span>${dbName}</span>`;
                if (state.activeDb === dbName) {
                    li.className = 'active';
                }
                li.addEventListener('click', () => selectDatabase(dbName));
                list.appendChild(li);
            });
        } else {
            showToast(data.message, 'error');
            list.innerHTML = '<li class="info-placeholder text-danger">Помилка завантаження</li>';
        }
    } catch (e) {
        showToast('Помилка завантаження баз: ' + e.message, 'error');
        list.innerHTML = '<li class="info-placeholder text-danger">Помилка мережі</li>';
    }
}

// Вибір бази даних
function selectDatabase(dbName) {
    state.activeDb = dbName;
    state.activeCollection = null;
    
    // Оновлення активного класу в списку БД
    document.querySelectorAll('#databases-list li').forEach(li => {
        const span = li.querySelector('span');
        if (span && span.textContent.trim() === dbName) {
            li.classList.add('active');
        } else {
            li.classList.remove('active');
        }
    });

    updateBreadcrumbs();
    resetActiveState();
    document.getElementById('btn-add-collection').disabled = false;
    fetchCollections();
}

// Отримання колекцій вибраної бази
async function fetchCollections() {
    const list = document.getElementById('collections-list');
    list.innerHTML = '<li class="loading-placeholder"><i class="fa-solid fa-spinner fa-spin"></i> Завантаження колекцій...</li>';
    
    try {
        const data = await apiCall(`/api/collections?db=${encodeURIComponent(state.activeDb)}`);
        if (data.success) {
            list.innerHTML = '';
            if (data.collections.length === 0) {
                list.innerHTML = '<li class="info-placeholder">Немає колекцій. Створіть нову!</li>';
                return;
            }
            data.collections.sort().forEach(collName => {
                const li = document.createElement('li');
                li.innerHTML = `<i class="fa-solid fa-table"></i> <span>${collName}</span>`;
                if (state.activeCollection === collName) {
                    li.className = 'active';
                }
                li.addEventListener('click', () => selectCollection(collName));
                list.appendChild(li);
            });
        } else {
            showToast(data.message, 'error');
            list.innerHTML = '<li class="info-placeholder text-danger">Не вдалося завантажити</li>';
        }
    } catch (e) {
        showToast('Помилка завантаження колекцій: ' + e.message, 'error');
    }
}

// Вибір колекції
function selectCollection(collName) {
    state.activeCollection = collName;
    
    // Оновлення активного класу в списку колекцій
    document.querySelectorAll('#collections-list li').forEach(li => {
        const span = li.querySelector('span');
        if (span && span.textContent.trim() === collName) {
            li.classList.add('active');
        } else {
            li.classList.remove('active');
        }
    });

    updateBreadcrumbs();
    document.getElementById('no-selection-state').classList.add('hidden');
    document.getElementById('active-state').classList.remove('hidden');

    // Перемикаємо на першу вкладку за замовчуванням при зміні колекції
    switchTab('tab-documents');
    fetchDocuments();
}

// Оновлення хлібних крихт
function updateBreadcrumbs() {
    document.getElementById('breadcrumb-db').textContent = state.activeDb || 'Без бази';
    document.getElementById('breadcrumb-coll').textContent = state.activeCollection || 'Без колекції';
    
    const separator = document.getElementById('breadcrumb-separator-coll');
    const crumbColl = document.getElementById('breadcrumb-coll');
    
    if (separator && crumbColl) {
        if (state.activeCollection) {
            separator.classList.remove('hidden');
            crumbColl.classList.remove('hidden');
        } else {
            separator.classList.add('hidden');
            crumbColl.classList.add('hidden');
        }
    }
}

// Отримання документів колекції
async function fetchDocuments() {
    if (!state.activeDb || !state.activeCollection) return;
    
    const filterInput = document.getElementById('filter-query').value.trim();
    const container = document.getElementById('documents-container');
    const tableContainer = document.getElementById('documents-table-container');
    const noDocsState = document.getElementById('no-documents-state');
    
    container.innerHTML = '<div class="loading-placeholder text-center"><i class="fa-solid fa-spinner fa-spin fa-2x"></i><br><br>Пошук документів...</div>';
    tableContainer.classList.add('hidden');
    noDocsState.classList.add('hidden');
    
    try {
        const data = await apiCall('/api/documents/find', 'POST', {
            db: state.activeDb,
            collection: state.activeCollection,
            filter: filterInput,
            limit: 50
        });
        
        if (data.success) {
            state.currentDocuments = data.documents;
            document.getElementById('docs-count').textContent = data.total_count;
            
            if (data.documents.length === 0) {
                container.innerHTML = '';
                noDocsState.classList.remove('hidden');
                return;
            }
            
            // Відображення відповідно до обраного режиму
            if (state.viewMode === 'cards') {
                container.classList.remove('hidden');
                renderDocumentsCards(data.documents);
            } else {
                container.classList.add('hidden');
                tableContainer.classList.remove('hidden');
                renderDocumentsTable(data.documents);
            }
        } else {
            showToast(data.message, 'error');
            container.innerHTML = `<div class="info-placeholder text-danger text-center"><i class="fa-solid fa-triangle-exclamation"></i> Помилка: ${data.message}</div>`;
        }
    } catch (e) {
        showToast('Помилка мережі: ' + e.message, 'error');
        container.innerHTML = '<div class="info-placeholder text-danger text-center"><i class="fa-solid fa-circle-exclamation"></i> Не вдалося з\'єднатися з сервером.</div>';
    }
}

// Рендеринг документів у вигляді карток
function renderDocumentsCards(documents) {
    const container = document.getElementById('documents-container');
    container.innerHTML = '';
    
    documents.forEach(doc => {
        const docCard = document.createElement('div');
        docCard.className = 'doc-card';
        
        // Витягуємо ID документа для показу
        const docId = doc._id?.$oid || doc._id;
        
        // Конвертація об'єкта в рядок JSON з красивим відступом
        const jsonText = JSON.stringify(doc, null, 4);
        
        docCard.innerHTML = `
            <div class="doc-header">
                <div class="doc-id-badge">
                    <span class="id-label">_id</span>
                    <span class="id-value" title="${docId}">${docId}</span>
                </div>
                <div class="doc-actions">
                    <button class="btn-edit" title="Редагувати документ">
                        <i class="fa-solid fa-pen-to-square"></i> Редагувати
                    </button>
                    <button class="btn-delete" title="Видалити документ">
                        <i class="fa-solid fa-trash-can"></i> Видалити
                    </button>
                </div>
            </div>
            <div class="doc-body">
                <button class="btn-copy-doc" title="Копіювати у буфер">
                    <i class="fa-solid fa-copy"></i> Копіювати
                </button>
                <pre><code>${escapeHTML(jsonText)}</code></pre>
            </div>
        `;
        
        // Події для кнопок редагування та видалення
        docCard.querySelector('.btn-edit').addEventListener('click', () => openEditModal(doc));
        docCard.querySelector('.btn-delete').addEventListener('click', () => openDeleteModal(docId));
        
        // Кнопка копіювання
        docCard.querySelector('.btn-copy-doc').addEventListener('click', (e) => {
            navigator.clipboard.writeText(jsonText).then(() => {
                showToast('Документ скопійовано в буфер обміну', 'success');
            }).catch(err => {
                showToast('Не вдалося скопіювати', 'error');
            });
        });
        
        container.appendChild(docCard);
    });
}

// Рендеринг документів у вигляді таблиці
function renderDocumentsTable(documents) {
    const thead = document.getElementById('documents-table-thead');
    const tbody = document.getElementById('documents-table-tbody');
    thead.innerHTML = '';
    tbody.innerHTML = '';
    
    if (!documents || documents.length === 0) return;
    
    // Збір усіх унікальних ключів першого рівня в документах (зберігаючи _id першим)
    const headersSet = new Set(['_id']);
    documents.forEach(doc => {
        Object.keys(doc).forEach(key => {
            if (key !== '_id') headersSet.add(key);
        });
    });
    const headers = Array.from(headersSet);
    
    // Рендер заголовочного рядка
    const trHead = document.createElement('tr');
    headers.forEach(h => {
        const th = document.createElement('th');
        th.textContent = h;
        trHead.appendChild(th);
    });
    const thActions = document.createElement('th');
    thActions.textContent = 'Дії';
    thActions.style.textAlign = 'right';
    trHead.appendChild(thActions);
    thead.appendChild(trHead);
    
    // Рендер рядків документів
    documents.forEach(doc => {
        const tr = document.createElement('tr');
        headers.forEach(h => {
            const td = document.createElement('td');
            if (doc[h] !== undefined) {
                const val = doc[h];
                if (typeof val === 'object' && val !== null) {
                    td.innerHTML = `<code>${escapeHTML(JSON.stringify(val))}</code>`;
                } else if (typeof val === 'string' && val.length > 35) {
                    td.textContent = val.substring(0, 35) + '...';
                    td.title = val;
                } else {
                    td.textContent = String(val);
                }
            } else {
                td.innerHTML = '<span class="text-muted">-</span>';
            }
            tr.appendChild(td);
        });
        
        // Кнопки дій
        const tdActions = document.createElement('td');
        tdActions.style.textAlign = 'right';
        
        const docId = doc._id?.$oid || doc._id;
        
        const btnEdit = document.createElement('button');
        btnEdit.className = 'btn btn-outline btn-sm';
        btnEdit.style.marginRight = '6px';
        btnEdit.innerHTML = '<i class="fa-solid fa-pen-to-square"></i>';
        btnEdit.title = 'Редагувати';
        btnEdit.onclick = () => openEditModal(doc);
        
        const btnDelete = document.createElement('button');
        btnDelete.className = 'btn btn-danger-outline btn-sm';
        btnDelete.innerHTML = '<i class="fa-solid fa-trash-can"></i>';
        btnDelete.title = 'Видалити';
        btnDelete.onclick = () => openDeleteModal(docId);
        
        tdActions.appendChild(btnEdit);
        tdActions.appendChild(btnDelete);
        tr.appendChild(tdActions);
        
        tbody.appendChild(tr);
    });
}

// Отримання та відображення індексів
async function fetchIndexes() {
    if (!state.activeDb || !state.activeCollection) return;
    const tbody = document.getElementById('indexes-table-tbody');
    tbody.innerHTML = '<tr><td colspan="5" class="text-center text-muted"><i class="fa-solid fa-spinner fa-spin"></i> Отримання індексів...</td></tr>';
    
    try {
        const data = await apiCall(`/api/indexes?db=${encodeURIComponent(state.activeDb)}&collection=${encodeURIComponent(state.activeCollection)}`);
        if (data.success) {
            tbody.innerHTML = '';
            if (data.indexes.length === 0) {
                tbody.innerHTML = '<tr><td colspan="5" class="text-center text-muted">Індексів не виявлено</td></tr>';
                return;
            }
            data.indexes.forEach(idx => {
                const tr = document.createElement('tr');
                
                // Перетворення ключів у читабельний рядок
                const keysStr = Object.entries(idx.key).map(([k, v]) => `${k}: ${v}`).join(', ');
                const isUnique = idx.unique ? '<span class="text-danger"><i class="fa-solid fa-check"></i> Так</span>' : '<span class="text-muted">Ні</span>';
                
                // Дефолтний індекс _id_ не можна видаляти
                const isIdIndex = idx.name === '_id_';
                const actionsHtml = isIdIndex 
                    ? '<span class="text-muted" style="font-size:12px; font-style:italic;">Системний</span>'
                    : `<button class="btn btn-danger-outline btn-sm btn-delete-index" data-name="${idx.name}"><i class="fa-solid fa-trash-can"></i> Видалити</button>`;
                
                tr.innerHTML = `
                    <td><strong>${idx.name}</strong></td>
                    <td><code>{ ${keysStr} }</code></td>
                    <td>${isUnique}</td>
                    <td>${idx.v || 2}</td>
                    <td>${actionsHtml}</td>
                `;
                
                if (!isIdIndex) {
                    tr.querySelector('.btn-delete-index').addEventListener('click', (e) => {
                        indexNameToDelete = e.currentTarget.dataset.name;
                        document.getElementById('delete-index-name-label').textContent = indexNameToDelete;
                        openModal('modal-delete-index');
                    });
                }
                
                tbody.appendChild(tr);
            });
        } else {
            tbody.innerHTML = `<tr><td colspan="5" class="text-center text-danger">Помилка: ${data.message}</td></tr>`;
        }
    } catch (e) {
        tbody.innerHTML = `<tr><td colspan="5" class="text-center text-danger">Не вдалося завантажити індекси</td></tr>`;
    }
}

// Отримання та відображення статистики колекції
async function fetchCollectionStats() {
    if (!state.activeDb || !state.activeCollection) return;
    
    // Скидаємо картки
    document.getElementById('stat-val-count').textContent = '...';
    document.getElementById('stat-val-size').textContent = '...';
    document.getElementById('stat-val-avg-size').textContent = '...';
    document.getElementById('stat-val-index-size').textContent = '...';
    
    try {
        const data = await apiCall(`/api/collection/stats?db=${encodeURIComponent(state.activeDb)}&collection=${encodeURIComponent(state.activeCollection)}`);
        if (data.success) {
            const s = data.stats;
            document.getElementById('stat-val-count').textContent = s.count.toLocaleString();
            document.getElementById('stat-val-size').textContent = formatBytes(s.size);
            document.getElementById('stat-val-avg-size').textContent = formatBytes(s.avgObjSize);
            document.getElementById('stat-val-index-size').textContent = formatBytes(s.totalIndexSize);
        } else {
            showToast('Не вдалося отримати статистику колекції', 'error');
        }
    } catch (e) {
        showToast('Помилка підключення при отриманні статистики', 'error');
    }
}

// Аналіз та відображення схеми документів
async function fetchSchema() {
    if (!state.activeDb || !state.activeCollection) return;
    
    const tbody = document.getElementById('schema-table-tbody');
    tbody.innerHTML = '<tr><td colspan="4" class="text-center text-muted"><i class="fa-solid fa-spinner fa-spin"></i> Сканування документів та аналіз типів...</td></tr>';
    
    try {
        const data = await apiCall(`/api/collection/schema?db=${encodeURIComponent(state.activeDb)}&collection=${encodeURIComponent(state.activeCollection)}`);
        if (data.success) {
            tbody.innerHTML = '';
            if (data.schema.length === 0) {
                tbody.innerHTML = '<tr><td colspan="4" class="text-center text-muted">Немає документів для аналізу схеми. Колекція порожня.</td></tr>';
                return;
            }
            data.schema.forEach(item => {
                const tr = document.createElement('tr');
                
                // Рендер тегів для типів даних
                const typeTags = item.types.map(t => `<span class="type-tag ${t.toLowerCase()}">${t}</span>`).join(' ');
                
                // Рендер прогрес-бару входження
                const progressHtml = `
                    <div class="occurrence-bar-wrapper">
                        <div class="occurrence-bar-outer">
                            <div class="occurrence-bar-inner" style="width: ${item.occurrence}%"></div>
                        </div>
                        <span class="occurrence-text">${item.occurrence}%</span>
                    </div>
                `;
                
                tr.innerHTML = `
                    <td><strong><code>${item.field}</code></strong></td>
                    <td>${typeTags}</td>
                    <td>${progressHtml}</td>
                    <td>${item.count} / 100</td>
                `;
                
                tbody.appendChild(tr);
            });
        } else {
            tbody.innerHTML = `<tr><td colspan="4" class="text-center text-danger">Помилка: ${data.message}</td></tr>`;
        }
    } catch (e) {
        tbody.innerHTML = `<tr><td colspan="4" class="text-center text-danger">Помилка мережі при аналізі схеми</td></tr>`;
    }
}

// Створення нової колекції
async function handleCreateCollection() {
    const collName = document.getElementById('new-collection-name').value.trim();
    if (!collName) {
        showToast('Введіть назву колекції', 'warning');
        return;
    }
    
    try {
        const data = await apiCall('/api/collections/create', 'POST', {
            db: state.activeDb,
            collection: collName
        });
        
        if (data.success) {
            showToast(data.message, 'success');
            closeModal('modal-create-collection');
            document.getElementById('new-collection-name').value = '';
            fetchCollections();
        } else {
            showToast(data.message, 'error');
        }
    } catch (e) {
        showToast('Помилка створення колекції: ' + e.message, 'error');
    }
}

// Вставка ОДНОГО документа
async function handleInsertOne() {
    const docStr = document.getElementById('new-doc-json').value.trim();
    if (!docStr) {
        showToast('Заповніть тіло документа', 'warning');
        return;
    }
    
    try {
        // Перевірка формату JSON на клієнті
        JSON.parse(docStr);
    } catch (e) {
        showToast('Некоректний формат JSON: ' + e.message, 'error');
        return;
    }
    
    try {
        const data = await apiCall('/api/documents/insert_one', 'POST', {
            db: state.activeDb,
            collection: state.activeCollection,
            document: docStr
        });
        
        if (data.success) {
            showToast(data.message, 'success');
            closeModal('modal-add-doc');
            fetchDocuments();
        } else {
            showToast(data.message, 'error');
        }
    } catch (e) {
        showToast('Помилка додавання документа: ' + e.message, 'error');
    }
}

// Вставка ГРУПИ документів
async function handleInsertMany() {
    const docsStr = document.getElementById('new-docs-json').value.trim();
    if (!docsStr) {
        showToast('Заповніть масив документів', 'warning');
        return;
    }
    
    try {
        const parsed = JSON.parse(docsStr);
        if (!Array.isArray(parsed)) {
            showToast('Дані повинні бути масивом об\'єктів [...]', 'warning');
            return;
        }
    } catch (e) {
        showToast('Некоректний формат JSON-масиву: ' + e.message, 'error');
        return;
    }
    
    try {
        const data = await apiCall('/api/documents/insert_many', 'POST', {
            db: state.activeDb,
            collection: state.activeCollection,
            documents: docsStr
        });
        
        if (data.success) {
            showToast(data.message, 'success');
            closeModal('modal-add-many');
            fetchDocuments();
        } else {
            showToast(data.message, 'error');
        }
    } catch (e) {
        showToast('Помилка додавання групи документів: ' + e.message, 'error');
    }
}

// Оновлення ОДНОГО документа
async function handleUpdateOne() {
    const docId = document.getElementById('edit-doc-id').value;
    const updateStr = document.getElementById('edit-doc-json').value.trim();
    
    if (!updateStr) {
        showToast('Заповніть JSON-дані для зміни', 'warning');
        return;
    }
    
    try {
        JSON.parse(updateStr);
    } catch (e) {
        showToast('Некоректний формат JSON для оновлення: ' + e.message, 'error');
        return;
    }
    
    try {
        const data = await apiCall('/api/documents/update_one', 'POST', {
            db: state.activeDb,
            collection: state.activeCollection,
            id: docId,
            update_data: updateStr
        });
        
        if (data.success) {
            showToast(data.message, 'success');
            closeModal('modal-edit-doc');
            fetchDocuments();
        } else {
            showToast(data.message, 'error');
        }
    } catch (e) {
        showToast('Помилка оновлення документа: ' + e.message, 'error');
    }
}

// Видалення ОДНОГО документа
async function handleDeleteOne() {
    if (!documentIdToDelete) return;
    
    try {
        const data = await apiCall('/api/documents/delete_one', 'POST', {
            db: state.activeDb,
            collection: state.activeCollection,
            id: documentIdToDelete
        });
        
        if (data.success) {
            showToast(data.message, 'success');
            closeModal('modal-delete-doc');
            fetchDocuments();
        } else {
            showToast(data.message, 'error');
        }
    } catch (e) {
        showToast('Помилка при видаленні: ' + e.message, 'error');
    } finally {
        documentIdToDelete = null;
    }
}

// Видалення ГРУПИ документів за фільтром
async function handleDeleteMany() {
    const filter = document.getElementById('filter-query').value.trim() || '{}';
    
    // Якщо фільтр порожній (видалення всього), вимагаємо чекбокс-підтвердження
    if (filter === '{}') {
        const isConfirmed = document.getElementById('confirm-delete-all').checked;
        if (!isConfirmed) {
            showToast('Будь ласка, поставте прапорець підтвердження', 'warning');
            return;
        }
    }
    
    try {
        const data = await apiCall('/api/documents/delete_many', 'POST', {
            db: state.activeDb,
            collection: state.activeCollection,
            filter: filter,
            confirm: true
        });
        
        if (data.success) {
            showToast(data.message, 'success');
            closeModal('modal-delete-many');
            fetchDocuments();
        } else {
            showToast(data.message, 'error');
        }
    } catch (e) {
        showToast('Помилка при видаленні групи: ' + e.message, 'error');
    }
}

// Створення нового індексу
async function handleCreateIndex() {
    const field = document.getElementById('new-index-field').value.trim();
    const direction = parseInt(document.getElementById('new-index-direction').value);
    const unique = document.getElementById('new-index-unique').checked;
    
    if (!field) {
        showToast('Введіть назву поля для індексу', 'warning');
        return;
    }
    
    try {
        const data = await apiCall('/api/indexes/create', 'POST', {
            db: state.activeDb,
            collection: state.activeCollection,
            field,
            direction,
            unique
        });
        
        if (data.success) {
            showToast(data.message, 'success');
            document.getElementById('new-index-field').value = '';
            document.getElementById('new-index-unique').checked = false;
            fetchIndexes();
        } else {
            showToast(data.message, 'error');
        }
    } catch (e) {
        showToast('Помилка створення індексу: ' + e.message, 'error');
    }
}

// Видалення індексу
async function handleDeleteIndex() {
    if (!indexNameToDelete) return;
    
    try {
        const data = await apiCall('/api/indexes/delete', 'POST', {
            db: state.activeDb,
            collection: state.activeCollection,
            name: indexNameToDelete
        });
        
        if (data.success) {
            showToast(data.message, 'success');
            closeModal('modal-delete-index');
            fetchIndexes();
        } else {
            showToast(data.message, 'error');
        }
    } catch (e) {
        showToast('Помилка при видаленні індексу: ' + e.message, 'error');
    } finally {
        indexNameToDelete = null;
    }
}

// Заповнення демонстраційними даними ShopDB
async function handleSeedDB() {
    const btn = document.getElementById('btn-seed-db');
    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Створення...';
    
    try {
        const data = await apiCall('/api/seed', 'POST');
        if (data.success) {
            showToast(data.message, 'success');
            await fetchDatabases();
            selectDatabase(data.db);
            setTimeout(() => {
                selectCollection(data.collection);
            }, 300);
        } else {
            showToast(data.message, 'error');
        }
    } catch (e) {
        showToast('Помилка генерації демо-даних: ' + e.message, 'error');
    } finally {
        btn.disabled = false;
        btn.innerHTML = '<i class="fa-solid fa-wand-magic-sparkles"></i> <span>Створити демо-БД \'ShopDB\'</span>';
    }
}

// Відкриття модалок з передачею контексту
function openEditModal(doc) {
    const docId = doc._id?.$oid || doc._id;
    document.getElementById('edit-doc-id').value = docId;
    
    // Підготовка JSON без поля _id для безпечного редагування
    const editCopy = { ...doc };
    delete editCopy._id;
    
    document.getElementById('edit-doc-json').value = JSON.stringify(editCopy, null, 4);
    openModal('modal-edit-doc');
}

function openDeleteModal(docId) {
    documentIdToDelete = docId;
    document.getElementById('delete-doc-id-label').textContent = docId;
    openModal('modal-delete-doc');
}

// Робота з модальними вікнами
function openModal(modalId) {
    document.getElementById(modalId).classList.add('active');
}

function closeModal(modalId) {
    document.getElementById(modalId).classList.remove('active');
}

// Візуальні сповіщення (Toast Notifications)
function showToast(message, type = 'info') {
    const container = document.getElementById('toast-container');
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    
    let icon = '<i class="fa-solid fa-circle-info"></i>';
    if (type === 'success') icon = '<i class="fa-solid fa-circle-check"></i>';
    if (type === 'error') icon = '<i class="fa-solid fa-circle-exclamation"></i>';
    if (type === 'warning') icon = '<i class="fa-solid fa-triangle-exclamation"></i>';
    
    toast.innerHTML = `
        ${icon}
        <span>${message}</span>
    `;
    
    container.appendChild(toast);
    
    // Видалення сповіщення через 4 секунди з анімацією згасання
    setTimeout(() => {
        toast.style.opacity = '0';
        setTimeout(() => {
            toast.remove();
        }, 200);
    }, 4000);
}

// Допоміжна функція: екранування символів HTML для безпеки виводу коду
function escapeHTML(str) {
    return str
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

// Допоміжна функція форматування розміру в байтах
function formatBytes(bytes) {
    if (bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
}

// Ініціалізація вкладки агрегації
function initAggregateTab() {
    const textarea = document.getElementById('aggregate-pipeline-json');
    if (textarea && !textarea.value.trim()) {
        applyAggregationTemplate('group-avg');
    }
}

// Застосування шаблонів агрегації
function applyAggregationTemplate(templateName) {
    const textarea = document.getElementById('aggregate-pipeline-json');
    if (!textarea) return;

    let pipeline = [];
    if (templateName === 'group-avg') {
        pipeline = [
            {
                "$match": { "price": { "$gt": 0 } }
            },
            {
                "$group": {
                    "_id": "$category",
                    "count": { "$sum": 1 },
                    "avgPrice": { "$avg": "$price" },
                    "maxPrice": { "$max": "$price" }
                }
            },
            {
                "$sort": { "avgPrice": -1 }
            }
        ];
    } else if (templateName === 'match-project') {
        pipeline = [
            {
                "$match": { "category": "Електроніка" }
            },
            {
                "$project": {
                    "_id": 1,
                    "name": 1,
                    "price_uah": "$price",
                    "inStock": { "$gt": ["$stock", 0] }
                }
            }
        ];
    } else if (templateName === 'sort-limit') {
        pipeline = [
            {
                "$sort": { "price": -1 }
            },
            {
                "$limit": 3
            }
        ];
    }

    textarea.value = JSON.stringify(pipeline, null, 2);
}

// Очищення вкладки агрегації
function handleResetAggregation() {
    const textarea = document.getElementById('aggregate-pipeline-json');
    if (textarea) textarea.value = '[\n  \n]';
    document.getElementById('agg-results-count').textContent = '0';
    document.getElementById('aggregate-results-container').innerHTML = `
        <div class="text-center text-muted py-5">
            <i class="fa-solid fa-circle-info fa-2x"></i>
            <p style="margin-top: 10px;">Конвеєр очищено. Введіть новий запит.</p>
        </div>
    `;
}

// Запуск агрегації
async function handleRunAggregation() {
    if (!state.activeDb || !state.activeCollection) {
        showToast('Спочатку виберіть базу даних та колекцію', 'warning');
        return;
    }

    const pipelineText = document.getElementById('aggregate-pipeline-json').value.trim();
    const container = document.getElementById('aggregate-results-container');
    
    if (!pipelineText) {
        showToast('Введіть JSON конвеєр агрегації', 'warning');
        return;
    }

    container.innerHTML = `
        <div class="text-center text-muted py-5">
            <i class="fa-solid fa-spinner fa-spin fa-2x"></i>
            <p style="margin-top: 10px;">Виконання агрегації...</p>
        </div>
    `;

    try {
        const response = await apiCall('/api/aggregate', 'POST', {
            db: state.activeDb,
            collection: state.activeCollection,
            pipeline: pipelineText
        });

        if (response.success) {
            const results = response.results;
            document.getElementById('agg-results-count').textContent = results.length;
            
            if (results.length === 0) {
                container.innerHTML = `
                    <div class="text-center text-muted py-5">
                        <i class="fa-solid fa-folder-open fa-2x"></i>
                        <p style="margin-top: 10px;">Агрегація повернула 0 документів.</p>
                    </div>
                `;
                return;
            }

            container.innerHTML = '';
            results.forEach(doc => {
                const card = document.createElement('div');
                card.className = 'document-card aggregate-result-card animate-fade-in';
                
                card.innerHTML = `
                    <pre class="json-code"><code>${escapeHTML(JSON.stringify(doc, null, 2))}</code></pre>
                `;
                container.appendChild(card);
            });
            showToast('Агрегацію виконано успішно!', 'success');
        } else {
            document.getElementById('agg-results-count').textContent = '0';
            container.innerHTML = `
                <div class="error-box" style="margin: 10px 0;">
                    <i class="fa-solid fa-circle-exclamation"></i>
                    <div>
                        <strong>Помилка виконання агрегації:</strong>
                        <p>${escapeHTML(response.message)}</p>
                    </div>
                </div>
            `;
            showToast('Помилка виконання агрегації', 'error');
        }
    } catch (e) {
        document.getElementById('agg-results-count').textContent = '0';
        container.innerHTML = `
            <div class="error-box" style="margin: 10px 0;">
                <i class="fa-solid fa-circle-exclamation"></i>
                <div>
                    <strong>Помилка запиту до сервера:</strong>
                    <p>${escapeHTML(e.message)}</p>
                </div>
            </div>
        `;
        showToast('Помилка сервера', 'error');
    }
}

// Запуск аналізу запиту (Explain Plan)
async function handleExplainQuery() {
    if (!state.activeDb || !state.activeCollection) {
        showToast('Спочатку виберіть базу даних та колекцію', 'warning');
        return;
    }

    const filterText = document.getElementById('filter-query').value.trim() || '{}';

    try {
        const response = await apiCall('/api/explain', 'POST', {
            db: state.activeDb,
            collection: state.activeCollection,
            filter: filterText
        });

        if (response.success) {
            const summary = response.summary;
            const fullExplain = response.explain;

            document.getElementById('explain-val-time').textContent = `${summary.executionTimeMillis} ms`;
            document.getElementById('explain-val-examined').textContent = summary.totalDocsExamined;
            document.getElementById('explain-val-returned').textContent = summary.nReturned;
            
            const scanVal = document.getElementById('explain-val-scan');
            const scanDesc = document.getElementById('explain-desc-scan');
            const cardScan = document.getElementById('explain-card-scan');
            const recBox = document.getElementById('explain-recommendation');
            const recText = document.getElementById('explain-recommendation-text');

            cardScan.className = 'explain-card';

            if (summary.isIndexUsed) {
                scanVal.textContent = 'IXSCAN ✅';
                scanVal.className = 'explain-card-value text-success';
                scanDesc.textContent = 'Використано індекси для пошуку';
                cardScan.classList.add('explain-success');
                
                recBox.className = 'explain-recommendation-box success';
                recBox.querySelector('i').className = 'fa-solid fa-circle-check';
                recText.textContent = 'Чудово! Запит повністю оптимізований, оскільки MongoDB використовує індекси (IXSCAN) для пошуку документів. Це запобігає перевантаженню оперативної пам\'яті.';
            } else if (summary.isCollScan) {
                scanVal.textContent = 'COLLSCAN ⚠️';
                scanVal.className = 'explain-card-value text-danger';
                scanDesc.textContent = 'Повне сканування всієї колекції';
                cardScan.classList.add('explain-danger');
                
                recBox.className = 'explain-recommendation-box danger';
                recBox.querySelector('i').className = 'fa-solid fa-triangle-exclamation';
                
                let searchFields = [];
                try {
                    const parsedFilter = JSON.parse(filterText);
                    searchFields = Object.keys(parsedFilter);
                } catch(e){}

                let fieldRec = searchFields.length > 0 ? `поля "${searchFields.join(', ')}"` : 'пошукового поля';
                recText.textContent = `Увага! Виявлено повне сканування всієї колекції (COLLSCAN). Це означає, що для пошуку MongoDB зчитує кожен документ із диска. Рекомендується створити індекс для ${fieldRec} на вкладці "Індекси", щоб прискорити виконання запитів.`;
            } else {
                scanVal.textContent = 'ІНШЕ ℹ️';
                scanVal.className = 'explain-card-value text-warning';
                scanDesc.textContent = `Стадії виконання: ${summary.stages.join(', ') || 'невідомо'}`;
                
                recBox.className = 'explain-recommendation-box warning';
                recBox.querySelector('i').className = 'fa-solid fa-circle-info';
                recText.textContent = 'Інформація про сканування обмежена або використано специфічні системні стадії. Перегляньте повний лог Explain для деталей.';
            }

            document.getElementById('explain-full-json').value = JSON.stringify(fullExplain, null, 2);
            openModal('modal-explain');
        } else {
            showToast(`Не вдалося виконати Explain: ${response.message}`, 'error');
        }
    } catch (e) {
        showToast(`Помилка під час аналізу: ${e.message}`, 'error');
    }
}

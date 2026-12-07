/* =========================================================
   SECTION 1: Shared helpers and feedback
   Small reusable functions keep page-specific behavior tidy.
========================================================= */
const storage = {
    read(key, fallback) {
        try {
            const value = localStorage.getItem(key);
            return value === null ? fallback : JSON.parse(value);
        } catch {
            return fallback;
        }
    },
    write(key, value) {
        try {
            localStorage.setItem(key, JSON.stringify(value));
        } catch {
            showToast("Your browser could not save this demo change.");
        }
    }
};

function showToast(message) {
    let toast = document.querySelector(".app-toast");
    if (!toast) {
        toast = document.createElement("div");
        toast.className = "app-toast";
        toast.setAttribute("role", "status");
        toast.setAttribute("aria-live", "polite");
        document.body.append(toast);
    }
    toast.textContent = message;
    toast.classList.add("is-visible");
    window.clearTimeout(showToast.timeoutId);
    showToast.timeoutId = window.setTimeout(() => toast.classList.remove("is-visible"), 2800);
}

function makeDialog(title, description = "") {
    const dialog = document.createElement("dialog");
    dialog.className = "app-dialog";
    const heading = document.createElement("h2");
    heading.textContent = title;
    dialog.append(heading);
    if (description) {
        const intro = document.createElement("p");
        intro.className = "dialog-intro";
        intro.textContent = description;
        dialog.append(intro);
    }
    document.body.append(dialog);
    dialog.addEventListener("click", (event) => {
        if (event.target === dialog) dialog.close();
    });
    dialog.addEventListener("close", () => dialog.remove(), { once: true });
    dialog.showModal();
    return dialog;
}

function addDialogClose(dialog) {
    const close = document.createElement("button");
    close.type = "button";
    close.className = "dialog-close";
    close.textContent = "Close";
    close.addEventListener("click", () => dialog.close());
    return close;
}

function normalizeText(value) {
    return value.toLocaleLowerCase().replace(/\s+/g, " ").trim();
}

/* =========================================================
   SECTION 2: Table data, filters, selection, and CSV export
   Data tables are editable and saved in this browser only.
========================================================= */
function getTableValues(row) {
    return Array.from(row.cells, (cell, index) => {
        if (index === 0 && cell.querySelector('input[type="checkbox"]')) return "";
        if (cell.querySelector(".status")) return cell.querySelector(".status").textContent.trim();
        const itemName = cell.querySelector(".item-name");
        if (itemName) return itemName.textContent.trim();
        return cell.textContent.replace(/•••/g, "").trim();
    });
}

function statusClass(value) {
    const status = normalizeText(value);
    if (status.includes("out") || status.includes("inactive") || status.includes("cancel")) return "out-stock";
    if (status.includes("low") || status.includes("pending") || status.includes("draft") || status.includes("partial") || status.includes("confirm")) return "low-stock";
    if (status.includes("order") || status.includes("ship")) return "ordered";
    return "in-stock";
}

function buildRow(template, values, headings) {
    const row = template.cloneNode(true);
    Array.from(row.cells).forEach((cell, index) => {
        if (index === 0) {
            const checkbox = cell.querySelector('input[type="checkbox"]');
            if (checkbox) {
                checkbox.checked = false;
                checkbox.setAttribute("aria-label", `Select ${values[1] || "record"}`);
            }
            return;
        }
        if (index === row.cells.length - 1 && /^(actions)?$/i.test(headings[index] || "")) return;

        const value = values[index] || "";
        const status = cell.querySelector(".status");
        const itemName = cell.querySelector(".item-name");
        const badge = cell.querySelector(".logo-badge");
        if (status) {
            status.textContent = value;
            status.className = `status ${statusClass(value)}`;
        } else if (itemName) {
            itemName.textContent = value;
            if (badge) badge.textContent = value.split(/\s+/).slice(0, 2).map((part) => part[0] || "").join("").toUpperCase();
        } else {
            cell.textContent = value;
            if (/value|cost|spend|amount/i.test(headings[index] || "")) cell.classList.add("amount");
            if (/order|number|sku/i.test(headings[index] || "")) cell.classList.add("item-name");
        }
    });
    return row;
}

function initTable(table) {
    const body = table.tBodies[0];
    if (!body || !body.rows.length) return;
    const template = body.rows[0].cloneNode(true);
    const headings = Array.from(table.tHead.rows[0].cells, (cell) => cell.textContent.trim());
    const key = `stockpro.rows:${location.pathname.toLowerCase()}`;
    const savedRows = storage.read(key, null);
    if (Array.isArray(savedRows)) {
        body.replaceChildren(...savedRows.map((values) => buildRow(template, values, headings)));
    }

    const state = { key, body, table, template, headings, search: "", status: "", page: 1 };
    const toolbar = table.closest(".panel")?.querySelector(".toolbar");
    const searchInput = toolbar?.querySelector('input[type="search"]');
    searchInput?.addEventListener("input", () => {
        state.search = normalizeText(searchInput.value);
        state.page = 1;
        updateTable(state);
    });

    const selectAll = table.querySelector('thead input[type="checkbox"]');
    selectAll?.addEventListener("change", () => {
        visibleRows(state).forEach((row) => {
            const checkbox = row.querySelector('input[type="checkbox"]');
            if (checkbox) checkbox.checked = selectAll.checked;
        });
    });
    body.addEventListener("change", (event) => {
        if (!event.target.matches('input[type="checkbox"]')) return;
        const checkboxes = Array.from(body.querySelectorAll('tr:not([hidden]) input[type="checkbox"]'));
        if (selectAll) selectAll.checked = checkboxes.length > 0 && checkboxes.every((checkbox) => checkbox.checked);
    });

    toolbar?.querySelectorAll(".tool-btn").forEach((button) => {
        if (/export/i.test(button.textContent)) button.addEventListener("click", () => exportTable(state));
        else if (/filter|all customers|all suppliers|all statuses/i.test(button.textContent)) {
            button.addEventListener("click", () => {
                const current = button.dataset.filter || "all";
                const isInventory = /inventory/i.test(document.title);
                const options = isInventory ? ["all", "low", "out"] : ["all", "active", "inactive"];
                const next = options[(options.indexOf(current) + 1) % options.length];
                button.dataset.filter = next;
                const label = Array.from(button.childNodes).find((node) => node.nodeType === Node.TEXT_NODE && node.textContent.trim());
                if (label) {
                    const base = button.dataset.baseLabel || button.textContent.trim();
                    button.dataset.baseLabel = base;
                    const noun = base.match(/customers|suppliers|statuses/i)?.[0];
                    label.textContent = isInventory
                        ? ` ${next === "all" ? "Filter" : next === "low" ? "Low Stock" : "Out of Stock"} `
                        : ` ${next === "all" ? `All ${noun}` : `${next[0].toUpperCase()}${next.slice(1)} ${noun}`} `;
                }
                state.status = next === "all" ? "" : next;
                state.page = 1;
                updateTable(state);
            });
        } else if (/sort/i.test(button.textContent)) {
            button.addEventListener("click", () => {
                const rows = Array.from(body.rows);
                const reversed = button.dataset.direction !== "descending";
                rows.sort((a, b) => getTableValues(a)[1].localeCompare(getTableValues(b)[1]) * (reversed ? 1 : -1));
                button.dataset.direction = reversed ? "descending" : "ascending";
                body.replaceChildren(...rows);
                saveTable(state);
                updateTable(state);
            });
        }
    });

    const tabs = table.closest(".content")?.querySelector(".tabs");
    tabs?.querySelectorAll(".tab").forEach((tab) => {
        tab.addEventListener("click", (event) => {
            event.preventDefault();
            tabs.querySelectorAll(".tab").forEach((item) => item.classList.remove("active"));
            tab.classList.add("active");
            state.status = normalizeText(tab.textContent).startsWith("all") ? "" : normalizeText(tab.getAttribute("href").slice(1));
            state.page = 1;
            updateTable(state);
        });
    });

    table.closest(".panel")?.querySelectorAll(".pagination .page").forEach((link) => {
        link.addEventListener("click", (event) => {
            event.preventDefault();
            const visible = matchingRows(state).length;
            const pageCount = Math.max(1, Math.ceil(visible / 5));
            if (link.getAttribute("href") === "#prev") state.page = Math.max(1, state.page - 1);
            else if (link.getAttribute("href") === "#next") state.page = Math.min(pageCount, state.page + 1);
            else state.page = Math.min(pageCount, Math.max(1, Number(link.textContent) || 1));
            updateTable(state);
        });
    });

    updateTable(state);
    return state;
}

function matchingRows(state) {
    return Array.from(state.body.rows).filter((row) => {
        const text = normalizeText(row.textContent);
        if (state.search && !text.includes(state.search)) return false;
        if (!state.status) return true;
        const rowStatus = normalizeText(row.querySelector(".status")?.textContent || "");
        if (state.status === "low") return rowStatus.includes("low");
        if (state.status === "out") return rowStatus.includes("out");
        if (state.status === "active") return rowStatus.includes("active");
        if (state.status === "inactive") return rowStatus.includes("inactive");
        return rowStatus.includes(state.status.replace(/s$/, ""));
    });
}

function visibleRows(state) {
    return Array.from(state.body.rows).filter((row) => !row.hidden);
}

function updateTable(state) {
    const matches = matchingRows(state);
    const pageSize = state.table.closest(".panel")?.querySelector(".pagination") ? 5 : Math.max(matches.length, 1);
    const pageCount = Math.max(1, Math.ceil(matches.length / pageSize));
    state.page = Math.min(state.page, pageCount);
    const start = (state.page - 1) * pageSize;
    Array.from(state.body.rows).forEach((row) => {
        const matchIndex = matches.indexOf(row);
        row.hidden = matchIndex < start || matchIndex >= start + pageSize;
    });
    const footer = state.table.closest(".panel")?.querySelector(".showing");
    if (footer) {
        const entity = footer.textContent.match(/\b(items|orders|customers|suppliers)\b/i)?.[1] || "records";
        const first = matches.length ? start + 1 : 0;
        const last = Math.min(start + pageSize, matches.length);
        footer.textContent = `Showing ${first}-${last} of ${matches.length} ${entity}`;
    }
    state.table.closest(".panel")?.querySelectorAll(".pagination .page").forEach((link) => {
        const href = link.getAttribute("href");
        const number = Number(link.textContent);
        const active = number === state.page;
        link.classList.toggle("active", active);
        link.setAttribute("aria-current", active ? "page" : "false");
        if (href === "#prev") link.setAttribute("aria-disabled", String(state.page === 1));
        if (href === "#next") link.setAttribute("aria-disabled", String(state.page === pageCount));
    });
}

function saveTable(state) {
    storage.write(state.key, Array.from(state.body.rows, getTableValues));
}

function exportTable(state) {
    const headings = state.headings.slice(1).filter((heading) => heading && !/^actions$/i.test(heading));
    const rows = matchingRows(state).map((row) => getTableValues(row).slice(1, headings.length + 1));
    downloadCsv(`${document.title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.csv`, [headings, ...rows]);
}

function downloadCsv(filename, rows) {
    const csv = rows.map((row) => row.map((value) => `"${String(value).replace(/"/g, '""')}"`).join(",")).join("\r\n");
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    link.download = filename;
    link.click();
    URL.revokeObjectURL(link.href);
    showToast("CSV export downloaded.");
}

/* =========================================================
   SECTION 3: Add, edit, view, and delete table records
   Dialog controls are created with DOM APIs to keep input safe.
========================================================= */
function openRecordForm(state, row = null) {
    const previous = row ? getTableValues(row) : [];
    const dialog = makeDialog(row ? "Edit record" : "Add record", "Changes are saved in this browser for the demo.");
    const form = document.createElement("form");
    form.className = "dialog-form";
    const fields = [];
    state.headings.forEach((heading, index) => {
        if (index === 0 || !heading || /^actions?$/i.test(heading)) return;
        const label = document.createElement("label");
        label.textContent = heading;
        const fieldName = normalizeText(heading);
        let control;
        if (fieldName.includes("status")) {
            control = document.createElement("select");
            const isOrderTable = /purchase|sales/i.test(document.title);
            const options = isOrderTable ? ["Draft", "Confirmed", "Shipped", "Delivered", "Pending", "Ordered", "Partial", "Received", "Cancelled"] : ["In Stock", "Low Stock", "Out of Stock", "Active", "Inactive", "Pending"];
            Array.from(new Set([previous[index], ...options].filter(Boolean))).forEach((value) => {
                const option = document.createElement("option");
                option.value = value;
                option.textContent = value;
                control.append(option);
            });
        } else {
            control = document.createElement("input");
            control.type = fieldName.includes("email") ? "email" : fieldName.includes("quantity") || fieldName.includes("orders") ? "number" : "text";
            if (control.type === "number") control.min = "0";
        }
        control.value = previous[index] || "";
        control.required = !fieldName.includes("expected") && !fieldName.includes("delivery");
        label.append(control);
        form.append(label);
        fields.push({ index, control });
    });
    const actions = document.createElement("div");
    actions.className = "dialog-actions";
    actions.append(addDialogClose(dialog));
    const submit = document.createElement("button");
    submit.type = "submit";
    submit.className = "dialog-primary";
    submit.textContent = row ? "Save changes" : "Add record";
    actions.append(submit);
    form.append(actions);
    form.addEventListener("submit", (event) => {
        event.preventDefault();
        const values = row ? getTableValues(row) : Array.from(state.template.cells, () => "");
        fields.forEach(({ index, control }) => { values[index] = control.value.trim(); });
        if (row) row.replaceWith(buildRow(state.template, values, state.headings));
        else {
            state.body.prepend(buildRow(state.template, values, state.headings));
            state.search = "";
            state.status = "";
            const content = state.table.closest(".content");
            const search = content?.querySelector('input[type="search"]');
            if (search) search.value = "";
            content?.querySelectorAll(".tabs .tab").forEach((tab) => tab.classList.toggle("active", normalizeText(tab.textContent).startsWith("all")));
            const filter = content?.querySelector(".toolbar [data-filter]");
            if (filter) {
                delete filter.dataset.filter;
                const label = Array.from(filter.childNodes).find((node) => node.nodeType === Node.TEXT_NODE && node.textContent.trim());
                if (label) label.textContent = ` ${filter.dataset.baseLabel || "Filter"} `;
            }
            state.page = 1;
        }
        saveTable(state);
        updateTable(state);
        dialog.close();
        showToast(row ? "Record updated." : "Record added.");
    });
    dialog.append(form);
    fields[0]?.control.focus();
}

function openRecordView(state, row) {
    const dialog = makeDialog("Record details");
    const list = document.createElement("dl");
    list.className = "dialog-details";
    const values = getTableValues(row);
    state.headings.forEach((heading, index) => {
        if (index === 0 || !heading || /^actions?$/i.test(heading)) return;
        const term = document.createElement("dt");
        term.textContent = heading;
        const value = document.createElement("dd");
        value.textContent = values[index] || "-";
        list.append(term, value);
    });
    const actions = document.createElement("div");
    actions.className = "dialog-actions";
    actions.append(addDialogClose(dialog));
    dialog.append(list, actions);
}

function openRowActions(state, row) {
    const dialog = makeDialog("Record actions", getTableValues(row)[1] || "Choose an action.");
    const actions = document.createElement("div");
    actions.className = "dialog-actions dialog-actions-stack";
    const view = document.createElement("button");
    view.type = "button";
    view.textContent = "View details";
    view.addEventListener("click", () => { dialog.close(); openRecordView(state, row); });
    const edit = document.createElement("button");
    edit.type = "button";
    edit.className = "dialog-primary";
    edit.textContent = "Edit record";
    edit.addEventListener("click", () => { dialog.close(); openRecordForm(state, row); });
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "dialog-danger";
    remove.textContent = "Delete record";
    remove.addEventListener("click", () => {
        if (!window.confirm("Delete this record? This cannot be undone.")) return;
        row.remove();
        saveTable(state);
        updateTable(state);
        dialog.close();
        showToast("Record deleted.");
    });
    actions.append(view, edit, remove, addDialogClose(dialog));
    dialog.append(actions);
}

function initRecordActions(state) {
    const panel = state.table.closest(".panel");
    state.table.closest(".content")?.querySelectorAll(".btn-add").forEach((button) => button.addEventListener("click", (event) => {
        event.preventDefault();
        openRecordForm(state);
    }));
    state.body.addEventListener("click", (event) => {
        const button = event.target.closest("button");
        if (!button) return;
        const row = button.closest("tr");
        if (!row) return;
        if (button.matches('[aria-label="View"]')) openRecordView(state, row);
        else if (button.matches('[aria-label="Edit"]')) openRecordForm(state, row);
        else if (button.matches(".more, [aria-label='More options']")) openRowActions(state, row);
    });
}

/* =========================================================
   SECTION 4: Settings, preferences, and logo preview
   Preferences persist locally and can be restored on reload.
========================================================= */
function initSettings() {
    const form = document.querySelector(".content > form");
    if (!form) return;
    const key = "stockpro.settings";
    const fields = Array.from(form.querySelectorAll("input:not([type=file]), select, textarea"));
    const saved = storage.read(key, {});
    fields.forEach((field, index) => {
        const id = field.id || (field.type === "radio" ? `${field.name}-${field.value}` : `${field.type || field.tagName}-${field.name || index}`);
        field.dataset.settingsKey = id;
        const value = saved[id];
        if (value === undefined) return;
        if (field.type === "checkbox" || field.type === "radio") field.checked = value;
        else field.value = value;
    });
    const applyTheme = () => {
        const theme = form.querySelector('input[name="theme"]:checked')?.value || "light";
        document.documentElement.dataset.theme = theme === "dark" ? "dark" : "light";
    };
    form.querySelectorAll('input[name="theme"]').forEach((input) => input.addEventListener("change", applyTheme));
    applyTheme();
    const accentColors = { purple: ["#5b2bd6", "#8c63ff"], blue: ["#1769aa", "#4a9bd6"], green: ["#176f69", "#48a99d"], orange: ["#a64f12", "#df8637"], red: ["#a42d35", "#d85d61"], gray: ["#46545a", "#7b898d"] };
    const applyAccent = (color) => {
        const values = accentColors[color];
        if (!values) return;
        document.documentElement.style.setProperty("--purple", values[0]);
        document.documentElement.style.setProperty("--purple-light", values[1]);
    };
    const color = form.querySelector('input[name="color"]:checked')?.value;
    if (color) applyAccent(color);
    form.querySelectorAll('input[name="color"]').forEach((input) => input.addEventListener("change", () => applyAccent(input.value)));

    form.addEventListener("submit", (event) => {
        event.preventDefault();
        const values = Object.fromEntries(fields.map((field) => [field.dataset.settingsKey, field.type === "checkbox" || field.type === "radio" ? field.checked : field.value]));
        storage.write(key, values);
        showToast("Settings saved in this browser.");
    });
    form.querySelector("#logo-file")?.addEventListener("change", (event) => {
        const file = event.target.files?.[0];
        if (!file) return;
        const image = document.createElement("img");
        image.alt = "Selected business logo preview";
        image.src = URL.createObjectURL(file);
        const preview = form.querySelector(".logo-preview");
        if (preview) preview.replaceChildren(image);
    });
    form.querySelectorAll(".tabs .tab").forEach((tab) => tab.addEventListener("click", () => {
        form.querySelectorAll(".tabs .tab").forEach((item) => item.classList.remove("active"));
        tab.classList.add("active");
    }));
    form.querySelectorAll(".mini-btn").forEach((button) => button.addEventListener("click", () => {
        showToast(button.textContent.trim() === "Update" ? "Password changes need a connected account service." : "No other active sessions in this demo.");
    }));
}

/* =========================================================
   SECTION 5: Login and signup form validation
   This is a front-end demo; it does not authenticate users.
========================================================= */
function initAuth() {
    const title = document.title.toLowerCase();
    const isSignup = title.includes("sign up");
    if (!title.includes("log in") && !isSignup) return;
    const card = document.querySelector(".auth-card");
    const button = card?.querySelector(".btn-block");
    const inputs = Array.from(card?.querySelectorAll(".field input") || []);
    if (!card || !button) return;
    const form = document.createElement("form");
    form.className = "auth-form";
    const firstField = card.querySelector(".field");
    firstField?.before(form);
    inputs.forEach((input) => {
        input.required = true;
        if (input.type === "password") input.minLength = 8;
        form.append(input.closest(".field"));
    });
    form.append(button);
    button.setAttribute("role", "button");
    button.textContent = isSignup ? "Create account" : "Log In";
    form.addEventListener("submit", (event) => {
        event.preventDefault();
        const password = card.querySelector("#password")?.value || "";
        const confirmation = card.querySelector("#confirm")?.value;
        if (isSignup && password !== confirmation) {
            card.querySelector("#confirm")?.setCustomValidity("Passwords do not match.");
            card.querySelector("#confirm")?.reportValidity();
            card.querySelector("#confirm")?.addEventListener("input", (inputEvent) => inputEvent.target.setCustomValidity(""), { once: true });
            return;
        }
        if (!form.reportValidity()) return;
        if (isSignup) {
            storage.write("stockpro.profile", { name: card.querySelector("#name")?.value.trim(), email: card.querySelector("#email")?.value.trim() });
        }
        showToast(isSignup ? "Demo account details accepted." : "Demo sign-in accepted.");
        window.setTimeout(() => { location.href = "../dashboard/dashboard.html"; }, 500);
    });
    card.querySelector(".forgot")?.addEventListener("click", (event) => {
        event.preventDefault();
        showToast("Password recovery needs a connected account service.");
    });
    card.querySelectorAll(".social-btns button").forEach((social) => social.addEventListener("click", () => {
        showToast(`${social.textContent.trim()} sign-in needs a connected provider.`);
    }));
}

/* =========================================================
   SECTION 6: Dashboard and report controls
   These controls update the visible demo state and export summaries.
========================================================= */
function initPageControls() {
    document.querySelectorAll(".date-btn, .top-actions .tool-btn").forEach((button) => {
        const choices = button.matches(".date-btn") ? ["Last 7 days", "Last 30 days", "Last 90 days", "This year"] : ["Last 7 Days", "Last 30 Days", "Last 90 Days", "This Year"];
        button.addEventListener("click", () => {
            const current = choices.indexOf(button.textContent.trim().replace(/\s+/g, " ").replace(/[⌄▼]/g, ""));
            const next = (current + 1) % choices.length;
            const textNode = Array.from(button.childNodes).find((node) => node.nodeType === Node.TEXT_NODE && node.textContent.trim());
            if (textNode) textNode.textContent = ` ${choices[next]} `;
            else button.textContent = choices[next];
            showToast(`Showing ${choices[next].toLowerCase()} in the demo view.`);
        });
    });
    document.querySelectorAll(".range .range-btn").forEach((button) => button.addEventListener("click", (event) => {
        event.preventDefault();
        button.closest(".range").querySelectorAll(".range-btn").forEach((item) => item.classList.remove("active"));
        button.classList.add("active");
        showToast(`Report range changed to ${button.textContent.trim()}.`);
    }));
    document.querySelectorAll('a[href="#export"], .reports-export').forEach((button) => button.addEventListener("click", (event) => {
        event.preventDefault();
        const data = Array.from(document.querySelectorAll(".kpi")).map((kpi) => [kpi.querySelector(".kpi-label")?.textContent.trim() || "Metric", kpi.querySelector(".kpi-value")?.textContent.trim() || ""]);
        downloadCsv("stockpro-report.csv", [["Metric", "Value"], ...data]);
    }));
    document.querySelectorAll(".side-nav .active").forEach((link) => link.addEventListener("click", (event) => {
        const href = link.getAttribute("href");
        if (!href || !href.includes(".html")) return;
        event.preventDefault();
        location.href = href;
    }));
}

/* =========================================================
   SECTION 7: Start the features used by the current page
   Each initializer exits quietly when its page is not present.
========================================================= */
document.addEventListener("DOMContentLoaded", () => {
    document.querySelectorAll("table").forEach((table) => {
        const state = initTable(table);
        if (state) initRecordActions(state);
    });
    initSettings();
    initAuth();
    initPageControls();
});
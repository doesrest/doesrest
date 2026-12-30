const WAIT = 500;
const SHORTEST_KEY = 8;

const make = (tag, text, attributes = {}) => {
  const element = document.createElement(tag);
  element.textContent = text;
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
  return element;
};

function prepare(form) {
  const { key, model, name, url, api } = form.elements;
  const list = form.querySelector("[role=listbox]");
  const hint = form.querySelector("[data-model-hint]");
  const keyHint = form.querySelector("[data-key-hint]");
  let models = [];
  let shown = [];
  let active = -1;
  let latest = 0;
  let timer;

  for (const [attribute, value] of Object.entries({ role: "combobox", "aria-controls": list.id, "aria-expanded": "false", "aria-autocomplete": "list" })) model.setAttribute(attribute, value);

  const providerOf = () => form.querySelector("[name=provider]:checked");

  function close() {
    list.hidden = true;
    model.setAttribute("aria-expanded", "false");
    model.removeAttribute("aria-activedescendant");
  }

  function mark(index) {
    list.children[active]?.setAttribute("aria-selected", "false");
    active = index;
    const option = list.children[active];
    if (!option) return model.removeAttribute("aria-activedescendant");
    option.setAttribute("aria-selected", "true");
    option.scrollIntoView({ block: "nearest" });
    model.setAttribute("aria-activedescendant", option.id);
  }

  function open(search = "") {
    if (!models.length) return;
    const words = search.toLowerCase().split(/\s+/).filter(Boolean);
    shown = models.filter(({ id, name: title }) => words.every((word) => `${id} ${title}`.toLowerCase().includes(word)));
    list.replaceChildren(
      ...shown.map(({ id, name: title }, index) => {
        const option = make("li", title, { role: "option", id: `model-${index}`, "aria-selected": "false" });
        if (title !== id) option.append(make("small", id));
        return option;
      }),
      ...(shown.length ? [] : [make("li", "No model with this name", { class: "none" })]),
    );
    list.hidden = false;
    model.setAttribute("aria-expanded", "true");
    mark(shown.length ? Math.max(0, shown.findIndex(({ id }) => id === model.value)) : -1);
  }

  function choose({ id, name: title }) {
    model.value = id;
    name.value = title;
    close();
  }

  function setWaiting(text) {
    models = [];
    close();
    model.value = "";
    name.value = "";
    model.readOnly = true;
    model.placeholder = text;
    hint.textContent = "";
    form.querySelector(".combobox").classList.remove("ready", "loading");
  }

  function showProblem(message) {
    clearProblem();
    const note = make("p", message, { class: "wrong", id: "error-key" });
    key.setAttribute("aria-invalid", "true");
    key.setAttribute("aria-describedby", note.id);
    key.after(note);
  }

  function clearProblem() {
    form.querySelector("#error-key")?.remove();
    key.removeAttribute("aria-invalid");
    key.removeAttribute("aria-describedby");
  }

  async function load() {
    const turn = ++latest;
    const { dataset, value } = providerOf();
    clearProblem();
    if (value === "other" && !url.validity.valid) return setWaiting("Enter a full address first");
    if (value === "other" && !url.value) return setWaiting("Enter the address first");
    if (!("open" in dataset) && !("saved" in dataset && !key.value) && key.value.trim().length < SHORTEST_KEY) return setWaiting("Enter your key first");
    setWaiting("Loading models");
    form.querySelector(".combobox").classList.add("loading");
    const answer = await fetch(form.dataset.modelForm, { method: "POST", body: new URLSearchParams(new FormData(form)), headers: { Accept: "application/json" } })
      .then((response) => response.json())
      .catch(() => ({ error: { message: "We couldn’t load the models. Try again." } }));
    if (turn !== latest) return;
    form.querySelector(".combobox").classList.remove("loading");
    if (answer.error?.field === "key") {
      showProblem(answer.error.message);
      return setWaiting("Enter your key first");
    }
    model.readOnly = false;
    models = answer.models ?? [];
    form.querySelector(".combobox").classList.toggle("ready", models.length > 0);
    model.placeholder = models.length ? `Search ${models.length} models` : "Type the model’s name";
    hint.textContent = answer.error?.message ?? (models.length ? "" : "This provider doesn’t share a list, so type the name.");
    if (models.length && document.activeElement === model) open();
  }

  function later() {
    latest++;
    clearTimeout(timer);
    timer = setTimeout(load, WAIT);
  }

  function showProvider() {
    const { dataset, value } = providerOf();
    keyHint.textContent = "saved" in dataset ? "Leave this empty to use the key you saved before." : "open" in dataset ? "Leave this empty if it doesn’t need one." : "Stored encrypted. ";
    if (dataset.keys && !("saved" in dataset)) keyHint.append(make("a", "Get a key", { href: dataset.keys, target: "_blank", rel: "noopener" }));
    key.value = "";
    if (value !== "other") url.value = "";
    load();
  }

  form.addEventListener("change", ({ target }) => {
    if (target.name === "provider") showProvider();
    if (target === api) load();
  });
  key.addEventListener("input", later);
  url.addEventListener("input", later);

  model.addEventListener("focus", () => open());
  model.addEventListener("click", () => list.hidden && open());
  model.addEventListener("blur", close);
  model.addEventListener("input", () => {
    name.value = "";
    open(model.value);
  });
  model.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !list.hidden) {
      event.stopPropagation();
      return close();
    }
    if (event.key === "Enter" && !list.hidden && shown[active]) {
      event.preventDefault();
      return choose(shown[active]);
    }
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (!step || !models.length) return;
    event.preventDefault();
    if (list.hidden) return open();
    if (shown.length) mark((active + step + shown.length) % shown.length);
  });
  list.addEventListener("pointerdown", (event) => event.preventDefault());
  list.addEventListener("click", ({ target }) => {
    const index = [...list.children].indexOf(target.closest("li"));
    if (shown[index]) choose(shown[index]);
  });

  showProvider();
}

const form = document.querySelector("[data-model-form]");
if (form) prepare(form);

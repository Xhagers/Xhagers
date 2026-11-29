/**
 * ============================================================================
 * ÑUQAMANTA PORTFOLIO - CORE APPLICATION (SUPABASE INTEGRATED - ROBUST)
 * ============================================================================
 */

// CREDENCIALES DE SUPABASE
const SUPABASE_URL = "https://zsldrikjdkktctxfjnru.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_2pAmwL_JQFEcBpG4m-I4dQ_RsE6JzRH";

// Inicializar cliente
const supabaseClient = window.supabase ? window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY) : null;

// ==================== 1. CONSTANTES Y CONFIGURACIÓN ====================
const STORAGE_KEYS = {
  PIN: "portfolio_owner_pin_v2",
  PROFILE: "portfolio_owner_profile_v2",
  THEME: "portfolio_theme_mode_v2",
  SOUND: "portfolio_sound_enabled_v2",
  PETS: "portfolio_cat_pet_count_v2"
};

const DEFAULT_PROFILE = {
  name: "Gerson Ramirez",
  role: "Fanático y Observador",
  bio: "Bienvenido seáis a este espacio donde la inventiva converge con la sapiencia.",
  tags: ["Creative Dev", "HTML5 Canvas", "Java", "Pixel Art"]
};

const state = {
  isAdmin: false,
  currentFilter: "Todos",
  searchQuery: "",
  projects: [],
  profile: { ...DEFAULT_PROFILE },
  theme: "day",
  soundEnabled: true,
  petCount: 0,
  deleteTargetId: null,
  activeViewerProject: null,
  activeDeviceMode: "full"
};

// ==================== 2. LÓGICA DE SUPABASE ====================
async function loadProjectsFromSupabase() {
  if (!supabaseClient) return;
  try {
    const { data, error } = await supabaseClient
      .from("projects")
      .select("*")
      .order("created_at", { ascending: false });

    if (error) throw error;
    state.projects = data || [];
  } catch (err) {
    console.error("Error al cargar proyectos:", err);
    showToast("No se pudieron cargar proyectos desde Supabase", true);
  }
  renderProjects();
}

async function saveProjectToSupabase(payload, id = null) {
  if (!supabaseClient) return;
  const form = $("form-project");
  const submitBtn = form.querySelector('button[type="submit"]');
  submitBtn.disabled = true;
  submitBtn.textContent = "Guardando...";
  try {
    if (id) {
      await supabaseClient.from("projects").update(payload).eq("id", id);
      showToast("Proyecto actualizado ✓");
    } else {
      await supabaseClient.from("projects").insert([payload]);
      showToast("Proyecto publicado ✓");
    }
    await loadProjectsFromSupabase();
  } catch (err) {
    showToast("Error guardando en Supabase", true);
    console.error(err);
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = "Guardar Proyecto";
  }
}

async function deleteProjectFromSupabase(id) {
  if (!supabaseClient) return;
  try {
    await supabaseClient.from("projects").delete().eq("id", id);
    showToast("Proyecto eliminado ✓");
    await loadProjectsFromSupabase();
  } catch (err) {
    showToast("Error al eliminar", true);
  }
}

// ==================== 3. UTILIDADES DOM & SEGURIDAD ====================
const $ = (id) => document.getElementById(id);

function escapeHtml(str = "") {
  return String(str).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#039;");
}

function getStoredPin() {
  return localStorage.getItem(STORAGE_KEYS.PIN) || "1234";
}

function showToast(message, isError = false) {
  const container = $("toast-container");
  if (!container) return;
  const toast = document.createElement("div");
  toast.className = `toast${isError ? " error" : ""}`;
  toast.innerHTML = `<span>${isError ? "⚠️" : "✨"}</span> <span>${escapeHtml(message)}</span>`;
  container.appendChild(toast);
  setTimeout(() => { toast.remove(); }, 2800);
}

function openModal(id) { $(id)?.classList.remove("hidden"); }
function closeModal(id) { $(id)?.classList.add("hidden"); if (id === "modal-code-viewer") $("viewer-iframe").srcdoc = ""; }

// ==================== 4. UI ENGINE (RENDERIZADO Y EVENTOS) ====================
function renderProjects() {
  const query = state.searchQuery.toLowerCase();
  const filtered = state.projects.filter((p) => {
    const matchesCat = state.currentFilter === "Todos" || p.category === state.currentFilter;
    const matchesSearch = !query || p.title.toLowerCase().includes(query) || (p.description || "").toLowerCase().includes(query);
    return matchesCat && matchesSearch;
  });

  $("projects-count").textContent = `${filtered.length} proyectos`;
  const container = $("projects-list");

  container.innerHTML = filtered.map((proj) => `
    <article class="project-item">
      <h3>${escapeHtml(proj.title)}</h3>
      <p>${escapeHtml(proj.description)}</p>
      <div class="project-actions">
        ${state.isAdmin ? `<button onclick="editProj('${proj.id}')">Editar</button> <button onclick="delProj('${proj.id}')">Eliminar</button>` : ""}
        <button onclick="viewProj('${proj.id}')">Ver</button>
      </div>
    </article>
  `).join("");
}

// Funciones globales para botones
window.editProj = (id) => { /* lógica de edición */ };
window.delProj = (id) => deleteProjectFromSupabase(id);
window.viewProj = (id) => { /* lógica de vista */ };

function updateAdminUI() {
  $("owner-toolbar").classList.toggle("hidden", !state.isAdmin);
  renderProjects();
}

function setupEvents() {
    $("form-pin").addEventListener("submit", (e) => {
        e.preventDefault();
        if ($("input-pin").value.trim() === getStoredPin()) {
            state.isAdmin = true;
            closeModal("modal-pin");
            updateAdminUI();
            showToast("Modo Propietario activado ✓");
        } else {
            showToast("PIN incorrecto", true);
        }
    });
}

// ==================== 15. INICIALIZACIÓN ====================
async function initApp() {
  // Cargar perfil local
  const savedProf = localStorage.getItem(STORAGE_KEYS.PROFILE);
  if(savedProf) state.profile = JSON.parse(savedProf);

  renderProfile();

  // Cargar proyectos de Supabase
  await loadProjectsFromSupabase();

  setupEvents();
}

document.addEventListener("DOMContentLoaded", initApp);

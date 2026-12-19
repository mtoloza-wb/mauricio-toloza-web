document.documentElement.classList.add("js");

const motionPreference = window.matchMedia("(prefers-reduced-motion: reduce)");
const mobileMenu = window.matchMedia("(max-width: 760px)");

/* --- motion engine: GSAP + ScrollTrigger + Lenis (vendored in assets/vendor) --- */
const hasGsap = typeof window.gsap !== "undefined" && typeof window.ScrollTrigger !== "undefined";
let lenis = null;
if (hasGsap) {
  gsap.registerPlugin(ScrollTrigger);
  if (!motionPreference.matches && typeof window.Lenis !== "undefined") {
    lenis = new Lenis();
    lenis.on("scroll", () => {
      ScrollTrigger.update();
      // escenas.js (loaded after this file) exposes scheduleScenes as a global
      if (typeof window.scheduleScenes === "function") window.scheduleScenes();
    });
    gsap.ticker.add(time => lenis.raf(time * 1000));
    gsap.ticker.lagSmoothing(0);
  }
}
const menu = document.querySelector(".menu-toggle");
const navigation = document.querySelector(".navigation");

function closeMenu() {
  menu.setAttribute("aria-expanded", "false");
  navigation.classList.remove("is-open");
}

menu.addEventListener("click", () => {
  const open = menu.getAttribute("aria-expanded") === "true";
  menu.setAttribute("aria-expanded", String(!open));
  navigation.classList.toggle("is-open", !open);
});
navigation.addEventListener("click", event => {
  if (event.target.closest("a")) closeMenu();
});
document.addEventListener("keydown", event => {
  if (event.key === "Escape" && menu.getAttribute("aria-expanded") === "true") {
    closeMenu();
    menu.focus();
  }
});
mobileMenu.addEventListener("change", closeMenu);

if ("IntersectionObserver" in window && !motionPreference.matches) {
  const revealThreshold = 0.15;
  const staggerStep = 100;
  const observer = new IntersectionObserver(entries => {
    let cardDelay = 0;
    for (const { target, isIntersecting, intersectionRatio } of entries) {
      if (!isIntersecting || intersectionRatio < revealThreshold) continue;

      if (target.classList.contains("service-card")) {
        target.style.setProperty("--reveal-stagger", cardDelay + "ms");
        cardDelay += staggerStep;
      }
      target.classList.remove("will-reveal");
      observer.unobserve(target);
    }
  }, { threshold: revealThreshold });

  for (const element of document.querySelectorAll(".reveal, .service-card")) {
    element.classList.add("will-reveal");
    observer.observe(element);
  }
}

const track = document.querySelector(".service-track");
const cards = [...track.querySelectorAll(".service-card")];
const controls = document.querySelector(".service-controls");
const previous = controls.querySelector('[data-scroll="-1"]');
const next = controls.querySelector('[data-scroll="1"]');
const tabs = [...document.querySelectorAll(".service-tabs a")];
let selectedCard = cards[0];

function cardOffset(card) {
  return card.offsetLeft - cards[0].offsetLeft;
}

function updateControls() {
  const limit = Math.max(0, track.scrollWidth - track.clientWidth);
  const offset = track.scrollLeft;
  previous.disabled = offset < 2;
  next.disabled = offset >= limit - 2;
  controls.style.setProperty("--scroll-progress", limit ? Math.min(1, Math.max(0, offset / limit)) : 1);
}

function selectCard(card) {
  selectedCard.classList.remove("is-selected");
  selectedCard = card;
  card.classList.add("is-selected");
  for (const tab of tabs) {
    if (tab.hash === "#" + card.id) tab.setAttribute("aria-current", "true");
    else tab.removeAttribute("aria-current");
  }
}

function moveByCard(direction) {
  const index = cards.indexOf(selectedCard);
  const indexAfterMove = Math.max(0, Math.min(cards.length - 1, index + direction));
  selectCard(cards[indexAfterMove]);
  scrollTrack(direction * cardOffset(cards[1]));
}

function scrollTrack(amount) {
  track.scrollBy({ left: amount, behavior: motionPreference.matches ? "instant" : "smooth" });
}

for (const button of [previous, next]) {
  button.addEventListener("click", () => moveByCard(Number(button.dataset.scroll)));
}
for (const tab of tabs) {
  tab.addEventListener("click", event => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    const card = document.getElementById(tab.hash.slice(1));
    if (!card) return;
    event.preventDefault();
    selectCard(card);
    track.scrollTo({ left: cardOffset(card), behavior: motionPreference.matches ? "instant" : "smooth" });
  });
}
track.addEventListener("keydown", event => {
  if (event.target !== track || !["ArrowLeft", "ArrowRight"].includes(event.key)) return;
  event.preventDefault();
  moveByCard(event.key === "ArrowLeft" ? -1 : 1);
});
track.addEventListener("scroll", updateControls, { passive: true });
window.addEventListener("resize", updateControls);
controls.hidden = false;
updateControls();

const form = document.querySelector(".contact-form");
const serviceField = form.elements.servicio;
const projectField = form.elements.proyecto;
const defaultPrompt = projectField.placeholder;

function updateProjectPrompt() {
  projectField.placeholder = serviceField.value === "proyecto-ejecutivo"
    ? "Indicá el tipo de edificio, la etapa actual, la superficie aproximada y cuándo necesitás la documentación."
    : defaultPrompt;
}

serviceField.addEventListener("change", updateProjectPrompt);
const draft = form.querySelector(".email-draft");
const messageField = draft.querySelector("textarea");
const mailLink = draft.querySelector(".draft-mail");
const status = draft.querySelector(".form-status");

function clearDraft() {
  draft.hidden = true;
  status.textContent = "";
}

for (const link of document.querySelectorAll("[data-service]")) {
  link.addEventListener("click", () => {
    serviceField.value = link.dataset.service;
    updateProjectPrompt();
    clearDraft();
  });
}

form.addEventListener("input", clearDraft);
form.addEventListener("submit", event => {
  event.preventDefault();
  const data = new FormData(form);
  const nombre = data.get("nombre").trim();
  const proyecto = data.get("proyecto").trim();
  if (!nombre || !proyecto) {
    const field = nombre ? form.elements.proyecto : form.elements.nombre;
    field.value = "";
    field.reportValidity();
    return;
  }

  const servicio = serviceField.selectedOptions[0].textContent;
  const asunto = "Consulta · " + (serviceField.value ? servicio : "Transformación digital");
  const texto = [
    "Hola Mauricio,",
    "",
    proyecto,
    "",
    "Nombre: " + nombre,
    "Empresa o estudio: " + (data.get("organizacion").trim() || "—"),
    "Email: " + data.get("email").trim(),
    "Me interesa: " + servicio,
  ].join("\n");

  messageField.value = texto;
  mailLink.href = "mailto:" + form.dataset.recipient + "?subject=" + encodeURIComponent(asunto) + "&body=" + encodeURIComponent(texto);
  draft.hidden = false;
  messageField.focus();
});

draft.querySelector(".copy-draft").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(messageField.value);
    status.textContent = "Mensaje copiado.";
  } catch {
    messageField.focus();
    messageField.select();
    status.textContent = "El texto quedó seleccionado para que lo copies.";
  }
});

form.hidden = false;

/* --- motion v2: count-up, timeline progress, hero parallax, magnetic cta --- */

/* hero indicators: visible from the start, so the count-up runs once the h1 has arrived (~700ms) */
const counters = [...document.querySelectorAll("[data-count]")];
function runCountUp(element) {
  const target = Number(element.dataset.count);
  const duration = 900;
  const start = performance.now();
  function tick(now) {
    const progress = Math.min(1, (now - start) / duration);
    element.textContent = Math.round(target * (1 - Math.pow(1 - progress, 3)));
    if (progress < 1) requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
}
if (!motionPreference.matches) {
  counters.forEach(element => { element.textContent = "0"; });
  setTimeout(() => counters.forEach(runCountUp), 700);
}

if ("IntersectionObserver" in window) {
  const sectionObserver = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      entry.target.classList.add("is-visible");
      sectionObserver.unobserve(entry.target);
    }
  }, { threshold: .1 });
  document.querySelectorAll(".section-enter").forEach(section => sectionObserver.observe(section));
} else {
  document.querySelectorAll(".section-enter").forEach(section => section.classList.add("is-visible"));
}

/* --- portfolio: horizontal route pinned on desktop, stacked pieces elsewhere ---
   Created before the timeline triggers below so their positions include the pin spacing. */
{
  const portfolio = document.querySelector(".portfolio");
  const portfolioTrack = portfolio && portfolio.querySelector(".portfolio-track");
  if (portfolio && portfolioTrack) {
    const panels = [...portfolio.querySelectorAll(".portfolio-panel")];
    const numerals = panels.map(panel => panel.querySelector(".portfolio-numeral"));
    const indexLinks = [...portfolio.querySelectorAll(".portfolio-index a")];
    const lastPanel = panels.length - 1;
    let routeTrigger = null;
    let routeEntered = false;

    const activate = panel => panel.classList.add("is-active");
    function setCurrent(index) {
      indexLinks.forEach((link, linkIndex) => {
        if (linkIndex === index) link.setAttribute("aria-current", "true");
        else link.removeAttribute("aria-current");
      });
    }
    function updateRoute(progress) {
      const position = progress * lastPanel;
      panels.forEach((panel, index) => {
        const offset = index - position; // 0 = centred, ±1 = one panel away
        if (numerals[index]) numerals[index].style.transform = "translate3d(" + (offset * window.innerWidth * .12).toFixed(1) + "px, 0, 0)";
        // draw once, when the panel centre is inside the central 60% of the viewport
        if (routeEntered && Math.abs(offset) <= .3) activate(panel);
      });
      setCurrent(Math.round(position));
      portfolio.style.setProperty("--route-progress", progress.toFixed(4));
    }
    const headerOffset = () => parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--header-height")) || 0;

    if (hasGsap) {
      gsap.matchMedia().add("(min-width: 761px) and (prefers-reduced-motion: no-preference)", () => {
        portfolio.classList.add("is-horizontal");
        const route = gsap.to(portfolioTrack, {
          xPercent: -100 * lastPanel / panels.length,
          ease: "none",
          onUpdate() { updateRoute(this.progress()); },
          scrollTrigger: {
            trigger: portfolio,
            start: () => "top " + headerOffset() + "px",
            end: () => "+=" + window.innerWidth * 1,
            pin: true,
            scrub: .6,
            anticipatePin: 1,
            invalidateOnRefresh: true,
            refreshPriority: 1,
          },
        });
        routeTrigger = route.scrollTrigger;
        ScrollTrigger.create({
          trigger: portfolio,
          start: "top 60%",
          onEnter: () => { routeEntered = true; updateRoute(route.progress()); },
          onEnterBack: () => { routeEntered = true; updateRoute(route.progress()); },
        });
        updateRoute(0);
        return () => {
          portfolio.classList.remove("is-horizontal");
          portfolio.style.removeProperty("--route-progress");
          numerals.forEach(numeral => { if (numeral) numeral.style.transform = ""; });
          routeTrigger = null;
        };
      });
    }

    for (const [index, link] of indexLinks.entries()) {
      link.addEventListener("click", event => {
        if (!routeTrigger) return;
        event.preventDefault();
        const target = routeTrigger.start + (routeTrigger.end - routeTrigger.start) * index / lastPanel;
        if (lenis) lenis.scrollTo(target);
        else window.scrollTo({ top: target, behavior: motionPreference.matches ? "auto" : "smooth" });
      });
    }

    // stacked layout (mobile, reduced motion, no GSAP): draw each piece as it enters
    if ("IntersectionObserver" in window) {
      const pieceObserver = new IntersectionObserver(entries => {
        for (const entry of entries) {
          if (!entry.isIntersecting || portfolio.classList.contains("is-horizontal")) continue;
          activate(entry.target);
          pieceObserver.unobserve(entry.target);
        }
      }, { threshold: .35 });
      panels.forEach(panel => pieceObserver.observe(panel));
    } else {
      panels.forEach(activate);
    }
  }
}

const timelineItems = [...document.querySelectorAll(".timeline-item")];
if (timelineItems.length && hasGsap) {
  timelineItems.forEach(item => ScrollTrigger.create({
    trigger: item,
    start: "top 70%",
    end: "bottom 30%",
    toggleClass: "is-active",
  }));
}

const heroImage = document.querySelector(".hero-image");
if (heroImage && hasGsap && !motionPreference.matches) {
  // same curve as before: translateY = min(scrollY * .12, 60) -> 60px over the first 500px of page scroll
  gsap.to(heroImage, {
    y: 60,
    ease: "none",
    scrollTrigger: { trigger: ".hero", start: 0, end: 500, scrub: true },
  });
}

const magneticButton = document.querySelector(".hero-actions .button.primary");
if (magneticButton && window.matchMedia("(hover: hover) and (pointer: fine)").matches && !motionPreference.matches) {
  magneticButton.addEventListener("mousemove", event => {
    const rect = magneticButton.getBoundingClientRect();
    const x = (event.clientX - rect.left - rect.width / 2) * .22;
    const y = (event.clientY - rect.top - rect.height / 2) * .32;
    magneticButton.style.transform = "translate(" + x + "px, " + y + "px)";
  });
  magneticButton.addEventListener("mouseleave", () => {
    magneticButton.style.transform = "";
  });
}

/* the pinned route adds ~200vw of scroll: recalculate once fonts and images have settled */
if (hasGsap) {
  window.addEventListener("load", () => ScrollTrigger.refresh());
  if (document.fonts) document.fonts.ready.then(() => ScrollTrigger.refresh());
}

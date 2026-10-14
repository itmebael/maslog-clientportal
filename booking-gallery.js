(function () {
  window.MaslogBookingGallery = {
    mount(container, images, name) {
      container.replaceChildren();
      if (!images.length) {
        const empty = document.createElement("p");
        empty.className = "booking-photo-placeholder";
        empty.textContent = "No property photos available";
        container.append(empty);
        return;
      }
      const track = document.createElement("div");
      track.className = "booking-photo-track";
      track.tabIndex = 0;
      track.setAttribute("role", "region");
      track.setAttribute("aria-roledescription", "carousel");
      track.setAttribute("aria-label", `${name} photos`);
      images.forEach((src, index) => {
        const slide = document.createElement("div");
        slide.className = "booking-photo-slide";
        const img = document.createElement("img");
        img.className = "booking-thumb";
        img.alt = `${name} — photo ${index + 1} of ${images.length}`;
        img.loading = "lazy";
        img.src = src;
        img.addEventListener("error", () => {
          slide.classList.add("booking-photo-placeholder");
          slide.textContent = `Photo ${index + 1} is unavailable`;
        }, { once: true });
        slide.append(img);
        track.append(slide);
      });
      container.append(track);
      if (images.length < 2) return;
      const controls = document.createElement("div");
      controls.className = "booking-photo-controls";
      const previous = document.createElement("button"), next = document.createElement("button");
      const counter = document.createElement("span");
      counter.setAttribute("aria-live", "polite");
      previous.type = next.type = "button";
      previous.textContent = "‹";
      next.textContent = "›";
      previous.setAttribute("aria-label", `Previous photo of ${name}`);
      next.setAttribute("aria-label", `Next photo of ${name}`);
      let current = 0;
      const update = () => {
        counter.textContent = `${current + 1} / ${images.length}`;
        previous.disabled = current === 0;
        next.disabled = current === images.length - 1;
      };
      const move = (delta) => {
        current = Math.max(0, Math.min(images.length - 1, current + delta));
        track.scrollTo({ left: current * track.clientWidth, behavior: "instant" });
        update();
      };
      previous.addEventListener("click", () => move(-1));
      next.addEventListener("click", () => move(1));
      track.addEventListener("keydown", (event) => {
        if (!["ArrowLeft", "ArrowRight"].includes(event.key)) return;
        event.preventDefault();
        move(event.key === "ArrowLeft" ? -1 : 1);
      });
      track.addEventListener("scroll", () => {
        if (!track.clientWidth) return;
        current = Math.max(0, Math.min(images.length - 1, Math.round(track.scrollLeft / track.clientWidth)));
        update();
      });
      controls.append(previous, counter, next);
      container.append(controls);
      update();
    },
  };
})();

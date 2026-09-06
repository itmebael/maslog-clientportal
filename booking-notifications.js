(function () {
  if (window.maslogBookingNotificationsStarted) return;
  window.maslogBookingNotificationsStarted = true;
  let checking = false;
  let popup = null;
  const seen = new Set();

  function storageKey(userId, code) {
    return `maslog_booking_approval_seen_${userId}_${code}`;
  }

  function showApproval(booking, session) {
    const previousFocus = document.activeElement;
    const dialog = document.createElement("dialog");
    popup = dialog;
    dialog.className = "booking-approval-popup";
    dialog.setAttribute("aria-labelledby", "bookingApprovalTitle");
    dialog.innerHTML = '<div class="approval-check" aria-hidden="true">✓</div><h2 id="bookingApprovalTitle">Congratulations!</h2><p>Your booking request has been approved.</p><p class="approval-booking"></p><p>Please arrive at Maslog Cold Spring on your booked date and time. Show your e-receipt to the staff to check in.</p><div class="approval-actions"><button type="button">Got it</button><a>View e-receipt</a></div>';
    dialog.querySelector(".approval-booking").textContent = `${booking.id} · ${booking.date} · ${booking.propertyName || "Entrance"}`;
    const params = new URLSearchParams({
      trx: booking.id, id: booking.id, date: booking.date, amount: String(booking.total),
      guests: String(Number(booking.entrance?.adult || 0) + Number(booking.entrance?.child || 0) + Number(booking.entrance?.senior || 0)),
      method: booking.payment === "gcash" ? "GCash" : "Cash", service: booking.propertyName || "Entrance",
      customer: session.fullName || "Client", approvedBy: booking.approvedBy || "Staff",
    });
    dialog.querySelector("a").href = "e-receipt.html?" + params.toString();
    const acknowledge = () => {
      const key = storageKey(session.userId, booking.id);
      seen.add(key);
      try { localStorage.setItem(key, "1"); } catch (_) {}
    };
    dialog.querySelector("a").addEventListener("click", acknowledge);
    dialog.querySelector("button").addEventListener("click", () => dialog.close());
    dialog.addEventListener("close", () => {
      acknowledge();
      dialog.remove();
      popup = null;
      previousFocus?.focus();
      checkApprovals();
    }, { once: true });
    document.body.appendChild(dialog);
    dialog.showModal();
  }

  async function checkApprovals() {
    const session = window.MaslogConfig?.getSession();
    if (checking || popup || document.hidden || session?.role !== "client" || !session.userId || !window.MaslogDB) return;
    checking = true;
    try {
      const bookings = await MaslogDB.listClientBookings(session.userId);
      const currentSession = MaslogConfig.getSession();
      if (currentSession?.role !== "client" || currentSession.userId !== session.userId) return;
      const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
      const booking = bookings.find((item) => {
        if (!["confirmed", "approved"].includes(item.status) || item.date < today) return false;
        const key = storageKey(session.userId, item.id);
        if (seen.has(key)) return false;
        try { return localStorage.getItem(key) !== "1"; } catch (_) { return true; }
      });
      if (booking) showApproval(booking, session);
    } catch (error) {
      console.warn("Booking approval check could not finish; it will retry.");
    } finally { checking = false; }
  }

  const style = document.createElement("style");
  style.textContent = `
    .booking-approval-popup { box-sizing: border-box; width: min(440px, calc(100vw - 32px)); max-height: 90vh; overflow: auto; padding: 28px; border: 0; border-radius: 22px; color: #1b4332; text-align: center; font-family: inherit; box-shadow: 0 20px 70px #0004; }
    .booking-approval-popup::backdrop { background: #082c20aa; }
    .booking-approval-popup h2 { margin: 14px 0 10px; }
    .booking-approval-popup p { line-height: 1.6; }
    .booking-approval-popup .approval-check { width: 56px; height: 56px; margin: auto; border-radius: 50%; background: #dcfce7; color: #15803d; font-size: 36px; }
    .booking-approval-popup .approval-booking { font-weight: 700; overflow-wrap: anywhere; }
    .booking-approval-popup .approval-actions { display: flex; flex-wrap: wrap; gap: 10px; justify-content: center; margin-top: 22px; }
    .booking-approval-popup button, .booking-approval-popup a { padding: 12px 18px; border-radius: 10px; border: 1px solid #c9ded2; font: inherit; font-weight: 600; cursor: pointer; text-decoration: none; }
    .booking-approval-popup button { background: #f0f7f3; color: #1b4332; }
    .booking-approval-popup a { background: #15803d; color: white; }
  `;
  document.head.appendChild(style);
  const timer = setInterval(checkApprovals, 15000);
  window.addEventListener("focus", checkApprovals);
  document.addEventListener("visibilitychange", checkApprovals);
  window.addEventListener("pageshow", checkApprovals);
  window.addEventListener("pagehide", () => clearInterval(timer), { once: true });
  checkApprovals();
})();

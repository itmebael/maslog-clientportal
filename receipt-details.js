(async function () {
  const params = new URLSearchParams(location.search);
  const session = MaslogConfig.getSession();
  const address = document.getElementById('resortAddress');
  try {
    const { data, error } = await MaslogConfig.getClient().from('system_settings').select('address').limit(1).maybeSingle();
    if (error) throw error;
    address.textContent = data?.address || 'Maslog Cold Spring';
  } catch { address.textContent = 'Maslog Cold Spring'; }
  const status = document.getElementById('receiptDetailsStatus');
  if (params.get('type') === 'supplemental') { status.textContent = ''; return; }
  if (!session?.userId) { status.textContent = 'Sign in to view the payment breakdown.'; return; }
  try {
    const { data: booking, error } = await MaslogConfig.getClient().from('bookings')
      .select('*, booking_line_items(*)').eq('booking_code', params.get('id') || params.get('trx'))
      .eq('client_user_id', session.userId).single();
    if (error) throw error;
    const guests = Number(booking.adults) + Number(booking.children) + Number(booking.seniors);
    document.getElementById('guestLabel').textContent = guests === 1 ? 'Guest' : 'Guests';
    document.getElementById('guests').textContent = guests;
    const formattedTotal = MaslogDB.formatMoney(booking.total_amount);
    document.getElementById('amount').textContent = formattedTotal;
    document.getElementById('breakdownTotal').textContent = formattedTotal;
    document.getElementById('time').textContent = new Date(booking.created_at).toLocaleTimeString('en-PH', { timeZone: 'Asia/Manila', hour: 'numeric', minute: '2-digit' }) + ' (Philippine time)';
    const isPaid = booking.payment_status === 'paid';
    document.querySelector('.row.amount span').textContent = isPaid ? 'Total Amount Paid' : 'Total Amount Due';
    document.getElementById('breakdownTotalLabel').textContent = isPaid ? 'Total Amount Paid' : 'Total Amount Due';
    document.getElementById('receiptStatus').textContent = booking.booking_status === 'cancelled' ? 'Booking Cancelled' : (isPaid ? 'Payment Verified' : 'Payment Pending');
    document.getElementById('paidOn').textContent = booking.payment_status === 'paid'
      ? 'Payment confirmed' : 'Pending payment verification';
    const list = document.getElementById('receiptLineItems');
    for (const item of booking.booking_line_items || []) {
      const row = document.createElement('p');
      row.textContent = item.description + ': ' + MaslogDB.formatMoney(item.line_total);
      list.append(row);
    }
    status.textContent = booking.booking_status === 'cancelled'
      ? 'Cancellation reason: ' + (booking.cancellation_reason || 'Not recorded') : '';
  } catch { status.textContent = 'Receipt breakdown could not load. Please reload to see the payment breakdown.'; }
})();

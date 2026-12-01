const { call } = S;
const r = await call('GET', '/admin/events/6f9d8d71-1d0e-4cb3-adb5-87947c89a52f');
const b = r.body;
const pick = ['title','eventType','childName','childAge','eventDate','startTime','endTime','status','location','locationText','guestCount','kidsCount','adultsCount','bookingName','color'];
return { status: r.status, keys: Object.keys(b), sample: Object.fromEntries(pick.filter((k) => k in b).map((k) => [k, b[k]])) };

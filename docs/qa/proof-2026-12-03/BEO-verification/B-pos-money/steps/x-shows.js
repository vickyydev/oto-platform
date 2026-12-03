// Read only: the park group's show list (entertainment templates): names, prices, billable.
const r = await S.A.call('GET', '/beo/entertainment-templates');
return { status: r.status, shows: (r.body ?? []).map((t) => ({ id: t.id, name: t.name, price: t.defaultPrice, billable: t.billableByDefault, active: t.isActive ?? null })) };

// Read only: the rest of the park's till menu (bar drinks, shows) for choosing the invented party's lines.
return S.tillMenu.slice(80).map((i) => `${i.code}|${i.name}|${i.priceSatang}|${i.station ?? ''}|${i.category ?? ''}`);

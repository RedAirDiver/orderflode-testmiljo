// Enkel EDIFACT ORDERS-tolkning (D96A m.fl.). Täcker de vanligaste
// segmenten – räcker för testdata, inte en fullständig EDI-implementation.
//   BGM+220+<ordernr>   DTM+137:<datum>:102   DTM+2:<leveransdatum>:102
//   NAD+BY+<kundnr>::9++<namn>   CUX+2:SEK:9
//   LIN+<nr>++<artikel>:IN  IMD+F++:::<text>  QTY+21:<antal>  PRI+AAA:<pris>

export function looksLikeEdifact(content) {
  return /^(UNA|UNB)/.test(String(content).trimStart()) || /UNH\+[^']*ORDERS/.test(content);
}

export function parseEdifact(content) {
  const raw = String(content);
  const una = raw.match(/^UNA(.)(.)(.)(.)(.)(.)/);
  const comp = una ? una[1] : ':';
  const elem = una ? una[2] : '+';
  const seg = una ? una[6] : "'";

  const segments = raw
    .replace(/^UNA....../, '')
    .split(seg)
    .map((s) => s.replace(/[\r\n]/g, '').trim())
    .filter(Boolean)
    .map((s) => s.split(elem).map((e) => e.split(comp)));

  const orders = [];
  let order = null;
  let line = null;
  const date = (v) => (v && /^\d{8}$/.test(v) ? `${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6, 8)}` : v);

  for (const [[tag], ...el] of segments) {
    switch (tag) {
      case 'UNH':
        order = { lines: [] };
        orders.push(order);
        line = null;
        break;
      case 'BGM':
        if (order) order.orderNumber = el[1]?.[0];
        break;
      case 'DTM': {
        const [q, v] = el[0] ?? [];
        if (!order) break;
        if (q === '137' || q === '4') order.orderDate = date(v);
        if (q === '2' || q === '69') (line ?? order).deliveryDate = date(v);
        break;
      }
      case 'NAD':
        if (order && el[0]?.[0] === 'BY') {
          order.customerNumber = el[1]?.[0];
          order.customer = el[3]?.[0] || el[2]?.[0] || order.customerNumber;
        }
        break;
      case 'CUX':
        if (order) order.currency = el[0]?.[1];
        break;
      case 'RFF':
        if (order && ['CR', 'ON'].includes(el[0]?.[0])) order.reference = el[0]?.[1];
        break;
      case 'LIN':
        line = { sku: el[2]?.[0] };
        order?.lines.push(line);
        break;
      case 'PIA':
        if (line && !line.sku) line.sku = el[1]?.[0];
        break;
      case 'IMD':
        if (line) line.description = el[2]?.[3] ?? el[2]?.[0];
        break;
      case 'QTY':
        if (line && ['21', '1'].includes(el[0]?.[0])) line.quantity = el[0]?.[1];
        break;
      case 'PRI':
        if (line) line.unitPrice = el[0]?.[1];
        break;
      case 'MOA':
        if (line && el[0]?.[0] === '203') line.lineTotal = el[0]?.[1];
        break;
      default:
        break;
    }
  }
  return orders;
}

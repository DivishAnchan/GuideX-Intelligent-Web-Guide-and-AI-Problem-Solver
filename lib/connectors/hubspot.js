// Real connector against HubSpot's live CRM API.
// Requires a free HubSpot developer account + a Private App token
// (Settings > Integrations > Private Apps) with crm.objects.contacts.read
// and crm.objects.deals.read scopes. Put the token in .env as
// HUBSPOT_PRIVATE_APP_TOKEN.

const BASE = 'https://api.hubapi.com';

function assertConfigured() {
  if (!process.env.HUBSPOT_PRIVATE_APP_TOKEN) {
    const err = new Error(
      'HUBSPOT_PRIVATE_APP_TOKEN is not set. Add a HubSpot private app token to .env to use this connector.'
    );
    err.code = 'CONNECTOR_NOT_CONFIGURED';
    throw err;
  }
}

async function hsFetch(pathname) {
  assertConfigured();
  const res = await fetch(`${BASE}${pathname}`, {
    headers: {
      Authorization: `Bearer ${process.env.HUBSPOT_PRIVATE_APP_TOKEN}`,
      'Content-Type': 'application/json',
    },
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`HubSpot API error ${res.status}: ${body}`);
  }
  return res.json();
}

async function listContacts(limit = 10) {
  const data = await hsFetch(
    `/crm/v3/objects/contacts?limit=${limit}&properties=email,firstname,lastname,lifecyclestage,hs_analytics_num_page_views,notes_last_updated`
  );
  return data.results || [];
}

async function getContactWithDeals(contactId) {
  const contact = await hsFetch(
    `/crm/v3/objects/contacts/${contactId}?properties=email,firstname,lastname,lifecyclestage&associations=deals`
  );

  let deals = [];
  const dealIds = contact.associations?.deals?.results?.map((d) => d.id) || [];
  if (dealIds.length) {
    const dealResults = await Promise.all(
      dealIds.map((id) => hsFetch(`/crm/v3/objects/deals/${id}?properties=dealname,amount,dealstage,closedate`))
    );
    deals = dealResults;
  }

  return {
    id: contact.id,
    email: contact.properties.email,
    name: `${contact.properties.firstname || ''} ${contact.properties.lastname || ''}`.trim(),
    lifecycleStage: contact.properties.lifecyclestage,
    deals: deals.map((d) => d.properties),
  };
}

module.exports = { listContacts, getContactWithDeals, assertConfigured };

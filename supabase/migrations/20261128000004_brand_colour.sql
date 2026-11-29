-- New brand palette (Teal & Saffron): default widget colour for new institutes.
alter table public.institutes alter column widget_branding
  set default '{"primary_color":"#0F766E","greeting":"Hi! How can I help you with admissions today?"}'::jsonb;

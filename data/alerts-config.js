// Public alerts configuration. Fill in ONLY public values.
// The Supabase anon key is designed to be public; row-level security protects the data.
// NEVER put the Supabase service_role key or the Resend API key here.
// Project: pnw-reseller-hub (ref mfrusxzrwjjsiigxwxuq, us-west-2). Legacy anon key is used
// because the pages also send it as "Authorization: Bearer", which needs a JWT-format key.
window.ALERTS_CONFIG = {
  enabled: true,            // live: alerts enabled
  supabaseUrl: "https://mfrusxzrwjjsiigxwxuq.supabase.co",
  supabaseAnonKey: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im1mcnVzeHpyd2pqc2lpZ3h3eHVxIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTg1NzcxNzQsImV4cCI6MjExNDE1MzE3NH0._68lolFRSZHMVu88Rf31ZYi5b3O0ao7gWuMs1x1uJcI"        // public anon key
};

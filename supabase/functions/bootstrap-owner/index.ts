import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-bootstrap-secret',
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const bootstrapSecret = Deno.env.get('BOOTSTRAP_SECRET');
    const providedSecret = req.headers.get('x-bootstrap-secret');

    if (!bootstrapSecret || providedSecret !== bootstrapSecret) {
      return new Response(JSON.stringify({ error: 'Unauthorized: invalid bootstrap secret' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const { business_id, email, password, full_name, phone } = await req.json();
    if (!business_id || !email || !password || !full_name) {
      return new Response(JSON.stringify({ error: 'Missing required fields' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const supabaseAdmin = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    );

    // Ensure no active owner exists for this business
    const { data: existingOwners, error: checkErr } = await supabaseAdmin
      .from('business_members')
      .select('id')
      .eq('business_id', business_id)
      .eq('role', 'owner')
      .eq('is_active', true);

    if (checkErr) throw checkErr;
    if (existingOwners && existingOwners.length > 0) {
      return new Response(JSON.stringify({ error: 'Active owner already exists for this business' }), {
        status: 409,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const { data: authData, error: authErr } = await supabaseAdmin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name },
    });
    if (authErr) throw authErr;

    const userId = authData.user.id;

    const { error: profileErr } = await supabaseAdmin.from('profiles').insert({
      id: userId,
      full_name,
      email,
      phone: phone ?? null,
      is_active: true,
    });
    if (profileErr) throw profileErr;

    const { error: memberErr } = await supabaseAdmin.from('business_members').insert({
      business_id,
      user_id: userId,
      role: 'owner',
      is_active: true,
    });
    if (memberErr) throw memberErr;

    await supabaseAdmin.from('audit_logs').insert({
      business_id,
      actor_id: userId,
      action: 'owner.bootstrap',
      entity_type: 'business_member',
      entity_id: userId,
      new_data: { email, role: 'owner' },
    });

    return new Response(JSON.stringify({ user_id: userId, email, role: 'owner' }), {
      status: 201,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: (err as Error).message }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});

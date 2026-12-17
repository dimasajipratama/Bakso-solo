import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

function jsonResponse(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return jsonResponse({ error: 'Missing Authorization header' }, 401);
    }

    const supabaseUser = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_ANON_KEY')!,
      { global: { headers: { Authorization: authHeader } } },
    );

    const { data: { user }, error: userErr } = await supabaseUser.auth.getUser();
    if (userErr || !user) {
      return jsonResponse({ error: 'Unauthorized' }, 401);
    }

    const supabaseAdmin = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    );

    const body = await req.json();
    const { action, business_id } = body;

    if (!business_id) {
      return jsonResponse({ error: 'business_id wajib diisi' }, 400);
    }

    // Verify actor's role in business
    const { data: actorMember } = await supabaseAdmin
      .from('business_members')
      .select('role, is_active')
      .eq('business_id', business_id)
      .eq('user_id', user.id)
      .single();

    if (!actorMember || !actorMember.is_active || !['owner', 'admin'].includes(actorMember.role)) {
      return jsonResponse({ error: 'Anda tidak memiliki izin untuk mengelola staff' }, 403);
    }

    if (action === 'create') {
      const { email, password, full_name, phone, role } = body;

      if (!email || !password || !full_name) {
        return jsonResponse({ error: 'Nama lengkap, email, dan password wajib diisi' }, 400);
      }

      if (typeof password !== 'string' || password.length < 6) {
        return jsonResponse({ error: 'Password minimal 6 karakter' }, 400);
      }

      if (role === 'owner') {
        return jsonResponse({ error: 'Tidak dapat membuat akun Owner melalui manajemen staff' }, 403);
      }

      const assignedRole = role ?? 'pic';
      if (!['admin', 'pic'].includes(assignedRole)) {
        return jsonResponse({ error: 'Role tidak valid. Pilih Admin atau PIC' }, 400);
      }

      const { data: newAuth, error: createErr } = await supabaseAdmin.auth.admin.createUser({
        email: String(email).trim(),
        password,
        email_confirm: true,
        user_metadata: { full_name: String(full_name).trim() },
      });
      if (createErr) {
        return jsonResponse({ error: createErr.message }, 400);
      }

      const { error: profileErr } = await supabaseAdmin.from('profiles').insert({
        id: newAuth.user.id,
        full_name: String(full_name).trim(),
        email: String(email).trim(),
        phone: phone ? String(phone).trim() : null,
        is_active: true,
      });
      if (profileErr) {
        return jsonResponse({ error: profileErr.message }, 400);
      }

      const { error: memberErr } = await supabaseAdmin.from('business_members').insert({
        business_id,
        user_id: newAuth.user.id,
        role: assignedRole,
        is_active: true,
      });
      if (memberErr) {
        return jsonResponse({ error: memberErr.message }, 400);
      }

      await supabaseAdmin.from('audit_logs').insert({
        business_id,
        actor_id: user.id,
        action: 'staff.create',
        entity_type: 'business_member',
        entity_id: newAuth.user.id,
        new_data: { email: String(email).trim(), full_name: String(full_name).trim(), role: assignedRole },
      });

      return jsonResponse({ user_id: newAuth.user.id }, 201);
    }

    if (action === 'update') {
      const { target_user_id, full_name, phone, role } = body;
      if (!target_user_id || !full_name) {
        return jsonResponse({ error: 'Data staff tidak lengkap' }, 400);
      }

      const { data: targetMember } = await supabaseAdmin
        .from('business_members')
        .select('role')
        .eq('business_id', business_id)
        .eq('user_id', target_user_id)
        .single();

      if (!targetMember) {
        return jsonResponse({ error: 'Staff tidak ditemukan' }, 404);
      }

      if (targetMember.role === 'owner' && actorMember.role !== 'owner') {
        return jsonResponse({ error: 'Admin tidak dapat mengubah akun Owner' }, 403);
      }

      if (role && targetMember.role !== 'owner') {
        if (role === 'owner') {
          return jsonResponse({ error: 'Tidak dapat mengubah role menjadi Owner' }, 403);
        }
        if (!['admin', 'pic'].includes(role)) {
          return jsonResponse({ error: 'Role tidak valid' }, 400);
        }
      }

      const { error: profileErr } = await supabaseAdmin
        .from('profiles')
        .update({
          full_name: String(full_name).trim(),
          phone: phone ? String(phone).trim() : null,
        })
        .eq('id', target_user_id);

      if (profileErr) {
        return jsonResponse({ error: profileErr.message }, 400);
      }

      await supabaseAdmin.auth.admin.updateUserById(target_user_id, {
        user_metadata: { full_name: String(full_name).trim() },
      });

      if (role && targetMember.role !== 'owner' && role !== targetMember.role) {
        const { error: roleErr } = await supabaseAdmin
          .from('business_members')
          .update({ role })
          .eq('business_id', business_id)
          .eq('user_id', target_user_id);
        if (roleErr) {
          return jsonResponse({ error: roleErr.message }, 400);
        }
      }

      await supabaseAdmin.from('audit_logs').insert({
        business_id,
        actor_id: user.id,
        action: 'staff.update',
        entity_type: 'business_member',
        entity_id: target_user_id,
        new_data: { full_name: String(full_name).trim(), phone: phone ?? null, role: role ?? targetMember.role },
      });

      return jsonResponse({ ok: true });
    }

    if (action === 'toggle_active') {
      const { target_user_id, is_active } = body;
      if (!target_user_id || typeof is_active !== 'boolean') {
        return jsonResponse({ error: 'Parameter tidak valid' }, 400);
      }

      if (target_user_id === user.id && !is_active) {
        return jsonResponse({ error: 'Anda tidak dapat menonaktifkan akun sendiri' }, 400);
      }

      const { data: targetMember } = await supabaseAdmin
        .from('business_members')
        .select('role')
        .eq('business_id', business_id)
        .eq('user_id', target_user_id)
        .single();

      if (!targetMember) {
        return jsonResponse({ error: 'Staff tidak ditemukan' }, 404);
      }

      if (targetMember.role === 'owner' && actorMember.role !== 'owner') {
        return jsonResponse({ error: 'Admin tidak dapat mengubah akun Owner' }, 403);
      }

      const { error: updateErr } = await supabaseAdmin
        .from('business_members')
        .update({ is_active })
        .eq('business_id', business_id)
        .eq('user_id', target_user_id);

      if (updateErr) {
        return jsonResponse({ error: updateErr.message }, 400);
      }

      await supabaseAdmin.from('audit_logs').insert({
        business_id,
        actor_id: user.id,
        action: is_active ? 'staff.enable' : 'staff.disable',
        entity_type: 'business_member',
        entity_id: target_user_id,
        new_data: { is_active },
      });

      return jsonResponse({ ok: true });
    }

    if (action === 'reset_password') {
      const { target_user_id, password } = body;
      if (!target_user_id || typeof password !== 'string' || password.length < 6) {
        return jsonResponse({ error: 'Password baru minimal 6 karakter' }, 400);
      }

      const { data: targetMember } = await supabaseAdmin
        .from('business_members')
        .select('role')
        .eq('business_id', business_id)
        .eq('user_id', target_user_id)
        .single();

      if (!targetMember) {
        return jsonResponse({ error: 'Staff tidak ditemukan' }, 404);
      }

      if (targetMember.role === 'owner' && actorMember.role !== 'owner') {
        return jsonResponse({ error: 'Admin tidak dapat mereset password akun Owner' }, 403);
      }

      const { error: resetErr } = await supabaseAdmin.auth.admin.updateUserById(target_user_id, {
        password,
      });

      if (resetErr) {
        return jsonResponse({ error: resetErr.message }, 400);
      }

      await supabaseAdmin.from('audit_logs').insert({
        business_id,
        actor_id: user.id,
        action: 'staff.reset_password',
        entity_type: 'business_member',
        entity_id: target_user_id,
      });

      return jsonResponse({ ok: true });
    }

    if (action === 'delete') {
      const { target_user_id } = body;
      if (!target_user_id) {
        return jsonResponse({ error: 'target_user_id wajib diisi' }, 400);
      }

      if (target_user_id === user.id) {
        return jsonResponse({ error: 'Anda tidak dapat menghapus akun sendiri' }, 400);
      }

      const { data: targetMember } = await supabaseAdmin
        .from('business_members')
        .select('role')
        .eq('business_id', business_id)
        .eq('user_id', target_user_id)
        .single();

      if (!targetMember) {
        return jsonResponse({ error: 'Staff tidak ditemukan' }, 404);
      }

      if (targetMember.role === 'owner') {
        return jsonResponse({ error: 'Akun Owner tidak dapat dihapus' }, 403);
      }

      const { error: deleteErr } = await supabaseAdmin
        .from('business_members')
        .delete()
        .eq('business_id', business_id)
        .eq('user_id', target_user_id);

      if (deleteErr) {
        return jsonResponse({ error: deleteErr.message }, 400);
      }

      await supabaseAdmin.from('audit_logs').insert({
        business_id,
        actor_id: user.id,
        action: 'staff.delete',
        entity_type: 'business_member',
        entity_id: target_user_id,
      });

      return jsonResponse({ ok: true });
    }

    return jsonResponse({ error: 'Unknown action' }, 400);
  } catch (err) {
    return jsonResponse({ error: (err as Error).message }, 500);
  }
});

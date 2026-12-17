import React, { createContext, useContext, useEffect, useState } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';
import type { AppRole, BusinessMember, Profile } from '@/types/database';

interface AuthContextValue {
  session: Session | null;
  user: User | null;
  profile: Profile | null;
  membership: BusinessMember | null;
  businessId: string | null;
  role: AppRole | null;
  permissions: Set<string>;
  loading: boolean;
  hasPermission: (key: string) => boolean;
  signOut: () => Promise<void>;
  refreshAuth: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [membership, setMembership] = useState<BusinessMember | null>(null);
  const [permissions, setPermissions] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);

  const loadUserContext = async (userId: string) => {
    try {
      const { data: prof } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', userId)
        .single();
      setProfile(prof ?? null);

      const { data: mem } = await supabase
        .from('business_members')
        .select('*, businesses(id, name, slug)')
        .eq('user_id', userId)
        .eq('is_active', true)
        .limit(1)
        .single();

      setMembership(mem ?? null);

      if (mem) {
        const [{ data: rolePerms }, { data: overrides }] = await Promise.all([
          supabase.from('role_permissions').select('permission_key').eq('role', mem.role),
          supabase
            .from('user_permission_overrides')
            .select('permission_key, effect')
            .eq('business_id', mem.business_id)
            .eq('user_id', userId),
        ]);

        const permSet = new Set<string>((rolePerms ?? []).map((r) => r.permission_key));
        for (const ov of overrides ?? []) {
          if (ov.effect === 'deny') permSet.delete(ov.permission_key);
          if (ov.effect === 'allow') permSet.add(ov.permission_key);
        }
        setPermissions(permSet);
      } else {
        setPermissions(new Set());
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session: s } }) => {
      setSession(s);
      if (s?.user) {
        loadUserContext(s.user.id);
      } else {
        setLoading(false);
      }
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, s) => {
      setSession(s);
      if (s?.user) {
        loadUserContext(s.user.id);
      } else {
        setProfile(null);
        setMembership(null);
        setPermissions(new Set());
        setLoading(false);
      }
    });

    return () => subscription.unsubscribe();
  }, []);

  const hasPermission = (key: string) => {
    if (!membership || !membership.is_active) return false;
    return permissions.has(key);
  };

  const signOut = async () => {
    await supabase.auth.signOut();
  };

  const refreshAuth = async () => {
    if (session?.user) {
      await loadUserContext(session.user.id);
    }
  };

  return (
    <AuthContext.Provider
      value={{
        session,
        user: session?.user ?? null,
        profile,
        membership,
        businessId: membership?.business_id ?? null,
        role: membership?.role ?? null,
        permissions,
        loading,
        hasPermission,
        signOut,
        refreshAuth,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}

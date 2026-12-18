import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { supabase } from '@/lib/supabase';
import { AlertBanner, Button, FormField, Input } from '@/components/ui';

const loginSchema = z.object({
  email: z.string().email('Email tidak valid'),
  password: z.string().min(6, 'Password minimal 6 karakter'),
});

type LoginForm = z.infer<typeof loginSchema>;

export function LoginPage() {
  const navigate = useNavigate();
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginForm>({
    resolver: zodResolver(loginSchema),
  });

  const onSubmit = async (values: LoginForm) => {
    setErrorMsg(null);
    const { error } = await supabase.auth.signInWithPassword({
      email: values.email,
      password: values.password,
    });
    if (error) {
      setErrorMsg(error.message);
      return;
    }
    navigate('/dashboard');
  };

  return (
    <div className="flex min-h-[100dvh] items-center justify-center bg-[#F7F6F2] px-4 py-8">
      <div className="w-full max-w-sm rounded-lg border border-[#E9E6E0] bg-white p-6 shadow-[0_1px_3px_0_rgba(36,36,36,0.04)] sm:p-7">
        <div className="mb-6 flex items-center gap-3 border-b border-[#E9E6E0] pb-4">
          <img
            src="/logo-bakso.jpeg"
            alt="Bakso Solo Pojok Umah"
            className="h-10 w-10 shrink-0 rounded-md object-cover"
          />
          <div className="min-w-0">
            <h1 className="truncate text-base font-semibold tracking-tight text-[#242424]">
              Bakso Solo Pojok Umah
            </h1>
            <p className="text-xs text-[#77736D]">Restaurant Operations Platform</p>
          </div>
        </div>

        {errorMsg && (
          <AlertBanner variant="danger" className="mb-4">
            {errorMsg}
          </AlertBanner>
        )}

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <FormField label="Email" error={errors.email?.message} required>
            <Input
              type="email"
              {...register('email')}
              placeholder="nama@baksopojokumah.id"
              autoComplete="email"
            />
          </FormField>

          <FormField label="Password" error={errors.password?.message} required>
            <Input
              type="password"
              {...register('password')}
              placeholder="••••••••"
              autoComplete="current-password"
            />
          </FormField>

          <Button
            type="submit"
            loading={isSubmitting}
            className="w-full"
          >
            {isSubmitting ? 'Memproses...' : 'Masuk'}
          </Button>
        </form>
      </div>
    </div>
  );
}

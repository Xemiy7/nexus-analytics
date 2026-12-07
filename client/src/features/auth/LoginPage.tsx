import { zodResolver } from '@hookform/resolvers/zod';
import { loginSchema, type SessionDto } from '@nexus/shared';
import { useMutation } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { Link, Navigate, useLocation, useNavigate } from 'react-router';
import { Button } from '../../components/ui/Button';
import { Field, Input, PasswordInput } from '../../components/ui/Field';
import { Alert } from '../../components/ui/States';
import { errorMessage } from '../../lib/errorMessage';
import { api, applyFieldErrors } from '../../lib/api';
import { AuthLayout } from './AuthLayout';
import { useSession } from './session';

export function LoginPage() {
  const { session, setSession } = useSession();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from ?? '/';

  const form = useForm({ resolver: zodResolver(loginSchema), defaultValues: { email: '', password: '' } });
  const mutation = useMutation({
    mutationFn: (values: { email: string; password: string }) =>
      api<SessionDto>('/auth/login', { method: 'POST', body: values, unscoped: true }),
    onSuccess: (data) => {
      setSession(data);
      navigate(from, { replace: true });
    },
    onError: (error) => applyFieldErrors(error, form.setError),
  });

  if (session) return <Navigate to={from} replace />;
  const { errors } = form.formState;

  return (
    <AuthLayout
      title="Sign in"
      subtitle="Welcome back. Sign in to your workspace."
      footer={
        <>
          New to Nexus?{' '}
          <Link to="/register" className="font-medium text-accent hover:underline">
            Create an account
          </Link>
        </>
      }
    >
      <form noValidate onSubmit={form.handleSubmit((values) => mutation.mutate(values))} className="space-y-4">
        {mutation.isError && !(mutation.error as { fieldErrors?: unknown }).fieldErrors ? (
          <Alert>{errorMessage(mutation.error)}</Alert>
        ) : null}
        <Field label="Email" error={errors.email?.message}>
          {({ id, describedBy, invalid }) => (
            <Input
              id={id}
              type="email"
              autoComplete="email"
              invalid={invalid}
              aria-describedby={describedBy}
              {...form.register('email')}
            />
          )}
        </Field>
        <Field label="Password" error={errors.password?.message}>
          {({ id, describedBy, invalid }) => (
            <PasswordInput
              id={id}
              autoComplete="current-password"
              invalid={invalid}
              aria-describedby={describedBy}
              {...form.register('password')}
            />
          )}
        </Field>
        <Button type="submit" className="w-full" loading={mutation.isPending}>
          Sign in
        </Button>
      </form>
    </AuthLayout>
  );
}

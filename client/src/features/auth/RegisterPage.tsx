import { zodResolver } from '@hookform/resolvers/zod';
import { registerSchema, type RegisterInput, type SessionDto } from '@nexus/shared';
import { useMutation } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { Link, Navigate, useNavigate } from 'react-router';
import { Button } from '../../components/ui/Button';
import { Field, Input, PasswordInput } from '../../components/ui/Field';
import { Alert } from '../../components/ui/States';
import { errorMessage } from '../../lib/errorMessage';
import { api, applyFieldErrors } from '../../lib/api';
import { AuthLayout } from './AuthLayout';
import { useSession } from './session';

export function RegisterPage() {
  const { session, setSession } = useSession();
  const navigate = useNavigate();
  const form = useForm({
    resolver: zodResolver(registerSchema),
    defaultValues: { name: '', email: '', password: '', workspaceName: '' },
  });
  const mutation = useMutation({
    mutationFn: (values: RegisterInput) =>
      api<SessionDto>('/auth/register', { method: 'POST', body: values, unscoped: true }),
    onSuccess: (data) => {
      setSession(data);
      navigate('/', { replace: true });
    },
    onError: (error) => applyFieldErrors(error, form.setError),
  });

  if (session) return <Navigate to="/" replace />;
  const { errors } = form.formState;

  return (
    <AuthLayout
      title="Create your account"
      subtitle="Set up a workspace for your team in under a minute."
      footer={
        <>
          Already have an account?{' '}
          <Link to="/login" className="font-medium text-accent hover:underline">
            Sign in
          </Link>
        </>
      }
    >
      <form noValidate onSubmit={form.handleSubmit((values) => mutation.mutate(values))} className="space-y-4">
        {mutation.isError && !(mutation.error as { fieldErrors?: unknown }).fieldErrors ? (
          <Alert>{errorMessage(mutation.error)}</Alert>
        ) : null}
        <Field label="Your name" error={errors.name?.message}>
          {({ id, describedBy, invalid }) => (
            <Input
              id={id}
              autoComplete="name"
              invalid={invalid}
              aria-describedby={describedBy}
              {...form.register('name')}
            />
          )}
        </Field>
        <Field label="Work email" error={errors.email?.message}>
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
        <Field
          label="Password"
          error={errors.password?.message}
          hint="At least 10 characters, with a letter and a number."
        >
          {({ id, describedBy, invalid }) => (
            <PasswordInput
              id={id}
              autoComplete="new-password"
              invalid={invalid}
              aria-describedby={describedBy}
              {...form.register('password')}
            />
          )}
        </Field>
        <Field label="Workspace name" error={errors.workspaceName?.message} hint="Usually your company or team name.">
          {({ id, describedBy, invalid }) => (
            <Input
              id={id}
              autoComplete="organization"
              invalid={invalid}
              aria-describedby={describedBy}
              {...form.register('workspaceName')}
            />
          )}
        </Field>
        <Button type="submit" className="w-full" loading={mutation.isPending}>
          Create account
        </Button>
      </form>
    </AuthLayout>
  );
}

'use client';

// Admin "unlock sign-in" dialog (ORQ-69 / D-41). Lifts an account lock early;
// a written reason is required and recorded in the audit log. Wired to
// `trpc.users.unlockLogin` (manage_users-gated + per-actor daily cap server-side).
// Mirrors `user-reset-password-form.tsx`.
import { useState, type ReactNode } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  FormItem,
  FormLabel,
  FormMessage,
  Textarea,
} from '@orqafy/ui';
import { trpc } from '@/trpc/react';
import { unlockLoginFormSchema, type UnlockLoginFormValues } from './schema';

export function UserUnlockLoginDialog({
  userId,
  userName,
  trigger,
}: {
  userId: string;
  userName: string;
  trigger: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState(false);
  const unlockLogin = trpc.users.unlockLogin.useMutation();

  const form = useForm<UnlockLoginFormValues>({
    resolver: zodResolver(unlockLoginFormSchema),
    defaultValues: { reason: '' },
  });
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = form;

  async function onSubmit(values: UnlockLoginFormValues) {
    await unlockLogin.mutateAsync({ userId, reason: values.reason });
    setDone(true);
  }

  function onOpenChange(next: boolean) {
    setOpen(next);
    if (next) {
      reset({ reason: '' });
      unlockLogin.reset();
      setDone(false);
    }
  }

  const topLevelError =
    unlockLogin.error !== null
      ? unlockLogin.error.data?.code === 'TOO_MANY_REQUESTS'
        ? 'Daily unlock limit reached. Try again tomorrow.'
        : unlockLogin.error.message || 'Something went wrong. Please try again.'
      : null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Unlock sign-in — {userName}</DialogTitle>
          <DialogDescription>
            Lift this account&apos;s temporary sign-in lock now. A network lock or a disabled
            password login is not affected (reset the password to re-enable a disabled account).
            The reason is recorded in the audit log.
          </DialogDescription>
        </DialogHeader>

        {done ? (
          <p role="status" aria-live="polite" className="text-sm text-foreground">
            Sign-in unlocked.
          </p>
        ) : (
          <form onSubmit={(e) => void handleSubmit(onSubmit)(e)} className="space-y-4">
            <FormItem>
              <FormLabel htmlFor="unlock-reason">Reason</FormLabel>
              <Textarea
                id="unlock-reason"
                rows={3}
                maxLength={500}
                aria-invalid={errors.reason !== undefined}
                {...register('reason')}
              />
              {errors.reason ? <FormMessage>{errors.reason.message}</FormMessage> : null}
            </FormItem>

            {topLevelError !== null ? (
              <p role="alert" className="text-sm text-destructive">
                {topLevelError}
              </p>
            ) : null}

            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={isSubmitting}>
                {isSubmitting ? 'Unlocking…' : 'Unlock sign-in'}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

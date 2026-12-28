import { useTranslation } from 'react-i18next';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { SignInForm } from './SignInForm';

export interface SignInDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** Mid-action sign in. Opens over the current screen so unsent text stays where it is. */
export function SignInDialog({ open, onOpenChange }: SignInDialogProps) {
  const { t } = useTranslation();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent closeLabel={t('common.close')} className="max-w-[27rem]">
        <DialogTitle>{t('signin.dialogTitle')}</DialogTitle>
        <DialogDescription>{t('signin.dialogDescription')}</DialogDescription>
        <div className="mt-6">
          <SignInForm />
        </div>
      </DialogContent>
    </Dialog>
  );
}

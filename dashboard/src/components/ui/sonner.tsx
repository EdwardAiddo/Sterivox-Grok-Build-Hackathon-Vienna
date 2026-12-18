import { Toaster as Sonner } from 'sonner'

export function Toaster() {
  return (
    <Sonner
      theme="light"
      position="top-center"
      visibleToasts={3}
      toastOptions={{
        className: 'sterivox-toast',
        descriptionClassName: 'sterivox-toast-desc',
      }}
    />
  )
}

import type { ComponentProps, ReactNode } from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/utils'
import { Link } from 'react-router-dom'
import { Layers, Moon, Sun, type LucideIcon } from 'lucide-react'

export const buttonVariants = cva('btn inline-flex items-center justify-center gap-2 font-semibold transition-colors disabled:pointer-events-none disabled:opacity-50', {
  variants: {
    variant: { default: 'primary', outline: 'outline-btn', ghost: 'ghost', destructive: 'danger' },
    size: { default: 'btn-md', icon: 'btn-icon', lg: 'btn-lg' },
  },
  defaultVariants: { variant: 'default', size: 'default' },
})
export function Button({ variant, size, className, ...props }: ComponentProps<'button'> & VariantProps<typeof buttonVariants>) {
  return <button data-slot="button" className={cn(buttonVariants({ variant, size }), className)} {...props}/>
}
export function Card({ className, ...props }: ComponentProps<'section'>) {
  return <section data-slot="card" className={cn('panel', className)} {...props}/>
}
export function Brand({ to = '/' }: { to?: string }) {
  return <Link className="brand" to={to} aria-label="CloudPulse home">
    <svg aria-hidden viewBox="0 0 48 40" width="40" height="36" fill="none" stroke="currentColor" strokeWidth="3.6" strokeLinecap="round" strokeLinejoin="round">
      <path d="M13 33H11a9 9 0 0 1-.5-18A13 13 0 0 1 36 14a9.5 9.5 0 1 1 1 19h-8"/>
      <path d="M11 24h7l4-10 5 14 3-6h6"/>
    </svg><span>CloudPulse</span>
  </Link>
}
export type Theme = { dark: boolean, toggle: () => void }
export function ThemeButton({ dark, toggle }: Theme) {
  return <Button variant="ghost" size="icon" aria-label={dark ? 'Use light mode' : 'Use dark mode'} onClick={toggle}>
    {dark ? <Sun/> : <Moon/>}
  </Button>
}
export function Loading({ label = 'Loading' }: { label?: string }) {
  return <div role="status" className="skeleton"><span className="sr-only">{label}</span><i/><i/><i/></div>
}
export function Empty({ children, icon: Icon = Layers }: { children: ReactNode, icon?: LucideIcon }) {
  return <div className="empty"><Icon size={28}/><div>{children}</div></div>
}
export function Badge({ status }: { status: string }) {
  return <span className="badge" data-status={status}>{status.toLowerCase()}</span>
}
export function date(value: string) {
  return new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'medium' })
}

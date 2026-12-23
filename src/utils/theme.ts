export type ThemeName =
  | 'modern-light'
  | 'dark-elegance'
  | 'vintage-rose'
  | 'sage-sanctuary'
  | 'midnight-charcoal'
  | 'lavender-dreams'
  | 'caramel-comfort'
  | 'arctic-frost'
  | 'crimson-night'
  | 'plum-blossom'
  | 'sage-meadow'

export interface ThemeOption {
  id: ThemeName
  name: string
  isDark: boolean
  page: string
  surface: string
  ink: string
  accent: string
}

export const themeOptions: ThemeOption[] = [
  { id: 'modern-light', name: 'Modern Light', isDark: false, page: '#fafafa', surface: '#ffffff', ink: '#080808', accent: '#3b82f6' },
  { id: 'vintage-rose', name: 'Vintage Rose', isDark: false, page: '#f8f3f3', surface: '#fffdfd', ink: '#1a0f11', accent: '#8a4a52' },
  { id: 'sage-sanctuary', name: 'Sage Sanctuary', isDark: false, page: '#f6f7ee', surface: '#fefefa', ink: '#212310', accent: '#646831' },
  { id: 'caramel-comfort', name: 'Caramel Comfort', isDark: false, page: '#f8f1ed', surface: '#fffdfb', ink: '#25160e', accent: '#935939' },
  { id: 'dark-elegance', name: 'Dark Elegance', isDark: true, page: '#0c0c0e', surface: '#141417', ink: '#f5f5f7', accent: '#3b82f6' },
  { id: 'midnight-charcoal', name: 'Midnight Charcoal', isDark: true, page: '#0d0b0b', surface: '#191616', ink: '#f5f4f4', accent: '#c4b8b8' },
  { id: 'lavender-dreams', name: 'Lavender Dreams', isDark: true, page: '#0e0b10', surface: '#18141a', ink: '#f6f3f8', accent: '#b89cc4' },
  { id: 'arctic-frost', name: 'Arctic Frost', isDark: true, page: '#0f1515', surface: '#151e1e', ink: '#f0f4f4', accent: '#2f9dff' },
  { id: 'crimson-night', name: 'Crimson Night', isDark: true, page: '#110d26', surface: '#221933', ink: '#eeecf9', accent: '#f0566a' },
  { id: 'plum-blossom', name: 'Plum Blossom', isDark: true, page: '#180510', surface: '#210816', ink: '#fde8f5', accent: '#ef43b0' },
  { id: 'sage-meadow', name: 'Sage Meadow', isDark: true, page: '#17181c', surface: '#1f2127', ink: '#f1f2f3', accent: '#7fa67a' },
]

export function applyTheme(theme: ThemeName): void {
  const option = themeOptions.find(({ id }) => id === theme) ?? themeOptions[0]
  const root = document.documentElement

  root.classList.toggle('dark', option.isDark)
  if (option.id === 'modern-light' || option.id === 'dark-elegance') {
    root.removeAttribute('data-theme')
  } else {
    root.setAttribute('data-theme', option.id)
  }
}

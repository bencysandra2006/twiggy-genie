import './globals.css';
export const metadata = { title: 'Twiggy Genie', description: 'Order food by chatting' };
export default function Layout({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}

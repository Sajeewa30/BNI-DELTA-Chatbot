import Chatbot from '../components/Chatbot';

export default function Home() {
  const config = {
    typingSpeedMs: 15,
    webhook: {
      route: 'general',
    },
    branding: {
      logo: '/logo.jpg',
      name: 'BNI Delta',
      welcomeText: 'Grow Your Business Through Trusted Referrals',
      responseTimeText: 'We typically respond right away',
      poweredBy: {
        text: 'Powered by BNI Delta',
        link: 'https://bnidelta.com/',
      },
    },
    style: {
      // BNI Brand Colors
      primaryColor: '#CF2030',      // BNI Red
      secondaryColor: '#2D2D2D',    // Charcoal
      position: 'right',
      backgroundColor: '#FFFFFF',   // White
      fontColor: '#4A4A4A',         // Slate Grey
    },
  };

  return (
    <main>
      <Chatbot config={config} />
    </main>
  );
}

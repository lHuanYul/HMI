import { type FC } from 'react';
import { Outlet } from 'react-router-dom';
import { Navbar } from './Navbar';
import { AlarmRinger } from './AlarmRinger';

export const Layout: FC = () => {
  return (
    <div className='min-h-screen bg-gray-50'>
      <Navbar />
      <AlarmRinger />
      <main>
        <Outlet />
      </main>
    </div>
  );
};

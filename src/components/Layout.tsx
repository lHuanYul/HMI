import { type FC } from 'react';
import { Outlet } from 'react-router-dom';
import { Navbar } from './Navbar';
import { MatlabConnectDialog } from './MatlabConnectDialog';

export const Layout: FC = () => {
  return (
    <div className='min-h-screen bg-gray-50'>
      <Navbar />
      <main>
        <Outlet />
      </main>
      <MatlabConnectDialog />
    </div>
  );
};

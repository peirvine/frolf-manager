/* eslint-disable @typescript-eslint/no-unused-vars */
import React, { Suspense, useEffect, useState } from 'react';
import { createTheme, ThemeProvider } from '@mui/material/styles';
import CssBaseline from '@mui/material/CssBaseline';
import LinearProgress from '@mui/material/LinearProgress';
import { auth } from "./firebase"
import { useAuthState } from "react-firebase-hooks/auth";
import Nav from './components/nav/nav'
import Home from './components/home/home'
import Footer from './components/footer/footer';
import ReminderNotice from './components/treasury/reminderNotice';
import { LeagueProvider } from './context/leagueContext';
import { useLocation, Outlet } from "react-router-dom";

import './App.scss';

const theme = createTheme({
  palette: {
    mode: 'light',
    primary: {
      main: '#0e4071',
    },
    secondary: {
      main: '#f50057',
    },
    background: {
      default: '#f4f6f9',
    },
  },
});

function App() {
  const [user] = useAuthState(auth);
  const location = useLocation()
  const { pathname } = location

  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <LeagueProvider user={user}>
      <div className="frolfLeague">
        <header className="frolfHeader">
            <Nav />
        </header>
        {pathname === "/" ? <Home /> : (
          // Pages lay themselves out on the gray background: title on top, content in white cards
          <main className="content">
            <Suspense fallback={<LinearProgress />}>
              <Outlet context={[user]} />
            </Suspense>
          </main>
        )}
        <Footer />
        <ReminderNotice />
      </div>
      </LeagueProvider>
    </ThemeProvider>
  );
}

export default App;

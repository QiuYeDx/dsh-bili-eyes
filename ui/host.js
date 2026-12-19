const React = require('react');
let Prim = {};
try { Prim = require('@deepseek-ai/dsh-client-ui-primitives'); } catch { /* 没有就用原生按钮 */ }
const { useState, useEffect, useCallback, useRef, useContext, createContext } = React;
const h = React.createElement;

export { Prim, React, createContext, h, useCallback, useContext, useEffect, useRef, useState };

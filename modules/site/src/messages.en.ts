import common from './messages/en.common';
import sites from './messages/en.sites';
import pages from './messages/en.pages';
import menus from './messages/en.menus';
import media from './messages/en.media';
import forms from './messages/en.forms';
import theme from './messages/en.theme';
import versions from './messages/en.versions';
import redirects from './messages/en.redirects';
import settings from './messages/en.settings';
import editor from './messages/en.editor';
import errors from './messages/en.errors';
import blocks from './messages/en.blocks';
import dynamic from './messages/en.dynamic';
import data from './messages/en.data';
import canvas from './messages/en.canvas';
import engine4 from './messages/en.engine4';
import design from './messages/en.design';
import admin from './messages/en.admin';
import polish from './messages/en.polish';
import round3 from './messages/en.round3';
import files from './messages/en.files';
import flows from './messages/en.flows';
import themes from './messages/en.themes';
import actions from './messages/en.actions';

/** The Site page's texts, English (the source language: the other languages are in messages.<code>.ts). One file per area under messages/. */
const en = { ...common, ...sites, ...pages, ...menus, ...media, ...forms, ...theme, ...versions, ...redirects, ...settings, ...editor, ...errors, ...blocks, ...data, ...dynamic, ...canvas, ...engine4, ...design, ...admin, ...polish, ...round3, ...files, ...flows, ...themes, ...actions };
export default en;

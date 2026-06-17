# Projektantrag – Chronix Core

## Projekttitel

**Chronix Core – Community at the Core**

## Projektbeschreibung

Chronix Core ist eine moderne Kommunikationsplattform nach dem Vorbild von Discord. Die Anwendung ermöglicht Benutzern die Erstellung von Communities (Servern), den Austausch über Text- und Sprachkanäle sowie die Kommunikation über Direktnachrichten.

Das System wird als Webanwendung mit einem **React-Frontend** und einem **C# (.NET)-Backend** entwickelt. Die Plattform soll skalierbar, sicher und erweiterbar sein. Die Datenhaltung erfolgt über eine relationale Datenbank mit Unterstützung für **MySQL**, **PostgreSQL** und **Microsoft SQL Server**. Zusätzlich wird eine Anmeldung über OAuth-Anbieter wie Google, GitHub und Discord unterstützt.

## Projektziele

- Entwicklung einer modernen Community-Plattform
- Echtzeit-Kommunikation über Textkanäle
- Verwaltung von Servern und Kanälen
- Benutzerverwaltung mit Rollen und Berechtigungen
- OAuth-Authentifizierung
- Skalierbare und wartbare Softwarearchitektur
- Professionelle REST-API für zukünftige Erweiterungen

## Technologien

### Backend

- C# / ASP.NET Core Web API
- SignalR für Echtzeit-Kommunikation
- Entity Framework Core
- JWT Authentication
- OAuth 2.0

### Frontend

- React
- TypeScript
- Tailwind CSS oder Material UI

### Datenbank

- MySQL (primär)
- Unterstützung für PostgreSQL und SQL Server

## Funktionale Anforderungen (User Stories)

### User Story 1 – Registrierung

**Als neuer Benutzer möchte ich ein Konto erstellen können, damit ich die Plattform nutzen kann.**

**Akzeptanzkriterien**

- Benutzername und E-Mail können registriert werden.
- Passwort wird sicher gehasht gespeichert.
- Benutzer erhält eine Bestätigung über die erfolgreiche Registrierung.

---

### User Story 2 – OAuth-Anmeldung

**Als Benutzer möchte ich mich mit Google, GitHub oder Discord anmelden können, damit ich kein neues Passwort erstellen muss.**

**Akzeptanzkriterien**

- OAuth-Anbieter können ausgewählt werden.
- Benutzerkonto wird automatisch erstellt oder verknüpft.
- Erfolgreiche Anmeldung erzeugt JWT-Token.

---

### User Story 3 – Server erstellen

**Als Benutzer möchte ich einen eigenen Server erstellen können, damit ich meine Community verwalten kann.**

**Akzeptanzkriterien**

- Servername kann festgelegt werden.
- Der Ersteller erhält automatisch Eigentümerrechte.
- Server wird in der Serverliste angezeigt.

---

### User Story 4 – Mitglieder einladen

**Als Serverbesitzer möchte ich andere Benutzer einladen können, damit meine Community wachsen kann.**

**Akzeptanzkriterien**

- Einladungslink kann erstellt werden.
- Benutzer können über den Link beitreten.
- Neue Mitglieder werden automatisch hinzugefügt.

---

### User Story 5 – Textkanäle erstellen

**Als Serveradministrator möchte ich Textkanäle erstellen können, damit Diskussionen organisiert werden können.**

**Akzeptanzkriterien**

- Kanalname kann definiert werden.
- Kanäle erscheinen im Server.
- Berechtigungen können gesetzt werden.

---

### User Story 6 – Nachrichten senden

**Als Benutzer möchte ich Nachrichten in Textkanälen senden können, damit ich mit anderen kommunizieren kann.**

**Akzeptanzkriterien**

- Nachrichten werden in Echtzeit übertragen.
- Nachrichten werden gespeichert.
- Nachrichten besitzen Zeitstempel.

---

### User Story 7 – Direktnachrichten

**Als Benutzer möchte ich anderen Benutzern Direktnachrichten senden können, damit ich privat kommunizieren kann.**

**Akzeptanzkriterien**

- Private Chats können gestartet werden.
- Nachrichten werden gespeichert.
- Nachrichten erscheinen in Echtzeit.

---

### User Story 8 – Rollenverwaltung

**Als Administrator möchte ich Rollen erstellen und verwalten können, damit ich Berechtigungen vergeben kann.**

**Akzeptanzkriterien**

- Rollen können erstellt, bearbeitet und gelöscht werden.
- Rollen besitzen Berechtigungen.
- Rollen können Benutzern zugewiesen werden.

---

### User Story 9 – Sprachkanäle

**Als Benutzer möchte ich Sprachkanälen beitreten können, damit ich mit anderen sprechen kann.**

**Akzeptanzkriterien**

- Sprachkanäle können betreten und verlassen werden.
- Benutzer sehen aktive Teilnehmer.
- Audioübertragung funktioniert in Echtzeit.

---

### User Story 10 – Benachrichtigungen

**Als Benutzer möchte ich Benachrichtigungen erhalten, wenn neue Nachrichten eingehen, damit ich keine wichtigen Informationen verpasse.**

**Akzeptanzkriterien**

- Ungelesene Nachrichten werden angezeigt.
- Push- oder In-App-Benachrichtigungen werden unterstützt.
- Benachrichtigungen können deaktiviert werden.

---

### User Story 11 – Freundesliste

**Als Benutzer möchte ich Freunde hinzufügen können, damit ich schnell mit bekannten Personen kommunizieren kann.**

**Akzeptanzkriterien**

- Freundschaftsanfragen können versendet werden.
- Anfragen können angenommen oder abgelehnt werden.
- Freunde erscheinen in einer Freundesliste.

---

### User Story 12 – Profilverwaltung

**Als Benutzer möchte ich mein Profil bearbeiten können, damit ich persönliche Informationen anpassen kann.**

**Akzeptanzkriterien**

- Profilbild kann hochgeladen werden.
- Anzeigename kann geändert werden.
- Status (Online, Abwesend, Beschäftigt) kann gesetzt werden.

## Nichtfunktionale Anforderungen

- Sichere Authentifizierung mit JWT und OAuth
- Verschlüsselte Passwortspeicherung (BCrypt/Argon2)
- Skalierbare Architektur
- REST-konforme API
- Responsive Benutzeroberfläche
- Hohe Wartbarkeit durch Clean Architecture
- Unterstützung von mindestens 1.000 gleichzeitigen Benutzern

## Projektergebnis

Am Ende des Projekts steht eine funktionsfähige erste Version von **Chronix Core**, die grundlegende Funktionen einer modernen Community- und Kommunikationsplattform bereitstellt und als Basis für zukünftige Erweiterungen wie Videoanrufe, Screen Sharing, Bots, Foren, Events und mobile Apps dient.

**Slogan:** _Chronix Core – Community at the Core._